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
  } catch (e) { console.error('site:', short(e)); out.siteError = true }
}

if (process.env.FIREBASE_SERVICE_ACCOUNT) {
  try {
    const { initializeApp, cert } = await import('firebase-admin/app')
    const { getAuth } = await import('firebase-admin/auth')
    const { getFirestore } = await import('firebase-admin/firestore')
    const app = initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) })
    let total = 0, week = 0, today = 0, token
    const weekAgo = ago(7).getTime(), dayStart = Date.parse(day(now))
    do {
      const page = await getAuth(app).listUsers(1000, token)
      for (const u of page.users) {
        total++
        const t = Date.parse(u.metadata.creationTime)
        if (t >= weekAgo) week++
        if (t >= dayStart) today++
      }
      token = page.pageToken
    } while (token)
    let saves = 0
    for (const d of (await getFirestore(app).collection('users').get()).docs) saves += Object.keys(d.data()?.saved || {}).length
    out.accounts = { total, week, today, saves }
  } catch (e) { console.error('accounts:', short(e)); out.accountsError = true }
}

fs.mkdirSync('stats', { recursive: true })
fs.writeFileSync('stats/stats.json', JSON.stringify(out, null, 1))
console.log('site:', out.site ? 'ok' : out.siteError ? 'failed' : 'skipped', '| accounts:', out.accounts ? 'ok' : out.accountsError ? 'failed' : 'skipped')
