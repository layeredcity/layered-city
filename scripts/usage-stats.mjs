// Gathers Layered City usage numbers for the stats widget and writes
// stats/stats.json. Aggregate counts only: no people, no emails, no addresses.
//  - Website (GoatCounter API, GOATCOUNTER_TOKEN): visitors per day for 30
//    days, top pages and countries this week.
//  - Accounts (Firebase Admin, FIREBASE_SERVICE_ACCOUNT): sign-ups and saves.
// The workflow publishes the file on the `stats` branch, where the widget
// reads it from raw.githubusercontent.com. The repo is public, so this
// script logs only whether each part worked, never the numbers.
import fs from 'node:fs'

const GC = 'https://layeredcity.goatcounter.com/api/v0'
const day = d => d.toISOString().slice(0, 10)
const now = new Date()
const ago = n => new Date(now.getTime() - n * 86400000)
const out = { updated: now.toISOString() }
const short = e => String(e?.message || e).replace(/\s+/g, ' ').slice(0, 160)

async function gc(path) {
  const r = await fetch(GC + path, { headers: { Authorization: 'Bearer ' + process.env.GOATCOUNTER_TOKEN, 'Content-Type': 'application/json' } })
  if (!r.ok) throw new Error(`GoatCounter ${path.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 100)}`)
  return r.json()
}

if (process.env.GOATCOUNTER_TOKEN) {
  try {
    // Times in RFC 3339, rounded to the hour, as the API asks.
    const hour = d => d.toISOString().slice(0, 13) + ':00:00Z'
    const range = n => `start=${encodeURIComponent(day(ago(n - 1)) + 'T00:00:00Z')}&end=${encodeURIComponent(hour(new Date(now.getTime() + 3600000)))}`
    const total = await gc(`/stats/total?${range(30)}`)
    const days = (total.stats || []).map(s => ({ day: s.day, visitors: s.daily ?? 0 }))
    const sum = n => days.slice(-n).reduce((a, d) => a + d.visitors, 0)
    const hits = await gc(`/stats/hits?${range(7)}&limit=8`)
    const places = await gc(`/stats/locations?${range(7)}&limit=6`)
    out.site = {
      today: days.at(-1)?.visitors ?? 0,
      week: sum(7),
      month: sum(30),
      days,
      pages: (hits.hits || []).filter(h => !h.event).map(h => ({ path: h.path, title: h.title || h.path, count: h.count ?? 0 })),
      countries: (places.stats || []).map(s => ({ name: s.name || s.id, count: s.count ?? 0 })),
    }
    // Where visitors came from this week: other sites by name, campaigns (?ref=…,
    // utm_source=…), and "Direct" for visits with no referrer.
    try {
      const refs = await gc(`/stats/toprefs?${range(7)}&limit=8`)
      out.site.sources = (refs.stats || []).map(s => ({ name: s.name || 'Direct', count: s.count ?? 0 }))
    } catch (e) { console.error('sources:', short(e)) }
  } catch (e) { console.error('site:', short(e)); out.siteError = true }
}

if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const { initializeApp, cert } = await import('firebase-admin/app')
    const { getAuth } = await import('firebase-admin/auth')
    const { getFirestore } = await import('firebase-admin/firestore')
    const app = initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) })
    // Accounts marked internal (Ryan's own) are left out of every count.
    const fs = getFirestore(app), users = []
    let token
    do { const page = await getAuth(app).listUsers(1000, token); users.push(...page.users); token = page.pageToken } while (token)
    // One-off: with MARK_SOLE_USER=1 and exactly 1 account, mark that account internal.
    if (process.env.MARK_SOLE_USER === '1') {
      if (users.length === 1) { await fs.doc('users/' + users[0].uid).set({ internal: true }, { merge: true }); console.log('marked the sole account internal') }
      else console.log('not marked: there is more than 1 account')
    }
    const docs = new Map((await fs.collection('users').get()).docs.map(d => [d.id, d.data() || {}]))
    let total = 0, week = 0, today = 0, saves = 0
    const weekAgo = ago(7).getTime(), dayStart = Date.parse(day(now))
    for (const u of users) {
      const data = docs.get(u.uid) || {}
      if (data.internal) continue
      total++
      const t = Date.parse(u.metadata.creationTime)
      if (t >= weekAgo) week++
      if (t >= dayStart) today++
      saves += Object.keys(data.saved || {}).length
    }
    out.accounts = { total, week, today, saves }
  } catch (e) { console.error('accounts:', short(e)); out.accountsError = true }
}

fs.mkdirSync('stats', { recursive: true })
fs.writeFileSync('stats/stats.json', JSON.stringify(out, null, 1))
console.log('site:', out.site ? 'ok' : out.siteError ? 'failed' : 'skipped', '| accounts:', out.accounts ? 'ok' : out.accountsError ? 'failed' : 'skipped')
