// Fetches the pages listed in events/sources/<city>.json and saves, for each,
// a plain-text copy with links kept inline ("text ⟨url⟩") plus any structured
// event data found (schema.org JSON-LD, or VEVENTs from an iCal feed). The
// weekly Events refresh reads these files, so it never has to open pages itself.
//
// Run: CITY=vienna node scripts/fetch-event-sources.mjs
// Then: node scripts/fetch-event-sources.mjs --health  (writes events/raw/_health.json)
//
// A source in `urls` is either a URL string or an object:
//   { "url": "…", "render": true, "critical": true, "minDates": 3 }
// - render: load the page in headless Chromium (for listings built with
//   JavaScript). Pages are also retried in the browser automatically when a
//   plain fetch errors, is refused (HTTP 4xx/5xx) or comes back thin.
// - critical: a source the city's list can't do without (the opera house, the
//   main concert hall). Failures are flagged louder in _health.json.
// - minDates: how many date-like strings a healthy page has (default 3). A
//   page with fewer is counted as failing, which catches empty JS shells.
//
// _status.json keeps each source's failure streak across runs, and
// events/raw/_health.json summarises every city's failing sources.
import fs from 'node:fs'
import path from 'node:path'

const HEALTH_ONLY = process.argv.includes('--health')
const CITY = (process.env.CITY || 'vienna').toLowerCase()
const cfg = HEALTH_ONLY ? { urls: {} } : JSON.parse(fs.readFileSync(`events/sources/${CITY}.json`, 'utf8'))
const OUT = `events/raw/${CITY}`
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const LANG = cfg.acceptLanguage || 'en,de;q=0.8,fr;q=0.6,it;q=0.6'

let prev = {}
if (!HEALTH_ONLY) {
  try { prev = JSON.parse(fs.readFileSync(path.join(OUT, '_status.json'), 'utf8')).status || {} } catch {}
  fs.rmSync(OUT, { recursive: true, force: true })
  fs.mkdirSync(OUT, { recursive: true })
}

const decode = s => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))

function toText(html, base) {
  let h = html
    .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  h = h.replace(/<a\b[^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
    let url = href
    try { url = new URL(decode(href), base).href } catch {}
    const t = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    return t ? ` ${t} ⟨${url}⟩ ` : ''
  })
  h = h.replace(/<time[^>]*datetime="([^"]+)"[^>]*>/gi, ' [$1] ')
  h = h.replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr|\/section|\/article)[^>]*>/gi, '\n')
  h = decode(h.replace(/<[^>]+>/g, ' '))
  return h.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean)
    .filter((l, i, a) => l !== a[i - 1]).join('\n')
}

function jsonLdEvents(html) {
  const out = []
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const walk = o => {
        if (!o || typeof o !== 'object') return
        if (Array.isArray(o)) return o.forEach(walk)
        const t = [].concat(o['@type'] || [])
        if (t.some(x => /Event|Exhibition/i.test(x))) out.push(o)
        Object.values(o).forEach(walk)
      }
      walk(JSON.parse(m[1]))
    } catch {}
  }
  return out
}

// iCal feeds: unfold lines, then read each VEVENT's main fields.
function icsEvents(ics) {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)
  const out = []
  let cur = null
  const unesc = s => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim()
  const when = v => {
    const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/)
    return m ? `${m[1]}-${m[2]}-${m[3]}${m[4] ? `T${m[4]}:${m[5]}` : ''}` : v
  }
  for (const l of lines) {
    if (l === 'BEGIN:VEVENT') cur = {}
    else if (l === 'END:VEVENT') { if (cur) out.push(cur); cur = null }
    else if (cur) {
      const i = l.indexOf(':'); if (i < 0) continue
      const key = l.slice(0, i).split(';')[0], val = l.slice(i + 1)
      if (key === 'SUMMARY') cur.name = unesc(val)
      else if (key === 'DTSTART') cur.startDate = when(val)
      else if (key === 'DTEND') cur.endDate = when(val)
      else if (key === 'LOCATION') cur.location = unesc(val)
      else if (key === 'URL') cur.url = val.trim()
      else if (key === 'DESCRIPTION') cur.description = unesc(val).slice(0, 600)
    }
  }
  return out
}

// Date-like strings (dd.mm., yyyy-mm-dd, dd/mm, month names in en/de/fr/it).
// A real listing page has many; a JavaScript shell or an error page has few.
const DATE_RE = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\.\d{1,2}\.|\b\d{1,2}\/\d{1,2}\b|\b\d{1,2}(?:st|nd|rd|th|er)?\.? (?:jan|feb|m[aä]r|apr|ma[iyg]|jun|jul|aug|sep|o[ck]t|ott|nov|d[eé][cz]|dic|janv|f[ée]v|avr|juin|juil|ao[uû]|gen|giu|lug|ago|set)[a-zäéû]*\.?|\b(?:jan|feb|m[aä]r|apr|ma[iyg]|jun|jul|aug|sep|o[ck]t|ott|nov|d[eé][cz]|dic|janv|f[ée]v|avr|juin|juil|ao[uû]|gen|giu|lug|ago|set)[a-zäéû]*\.? \d{1,2}\b/gi
const countDates = t => (t.match(DATE_RE) || []).length

async function plainFetch(url) {
  const res = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(30000),
    headers: { 'user-agent': UA, 'accept-language': LANG, accept: 'text/html,application/xhtml+xml,text/calendar;q=0.9,*/*;q=0.8' },
  })
  return { body: await res.text(), final: res.url, http: res.status, type: res.headers.get('content-type') || '' }
}

let browser
async function browserFetch(url) {
  if (!browser) {
    const { chromium } = await import('playwright')
    browser = await chromium.launch()
  }
  const ctx = await browser.newContext({ userAgent: UA, locale: LANG.split(',')[0], extraHTTPHeaders: { 'accept-language': LANG } })
  const page = await ctx.newPage()
  try {
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 })
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {})
    // Scroll to the bottom a few times so lazy-loaded listings appear.
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {})
      await page.waitForTimeout(800)
    }
    return { body: await page.content(), final: page.url(), http: res ? res.status() : 0, type: 'text/html' }
  } finally {
    await ctx.close()
  }
}

function parse(r) {
  const isIcs = /text\/calendar/i.test(r.type) || /^BEGIN:VCALENDAR/m.test(r.body.slice(0, 500))
  if (isIcs) {
    const ev = icsEvents(r.body)
    const text = ev.map(e => `${e.startDate}${e.endDate ? ` – ${e.endDate}` : ''} | ${e.name}${e.location ? ` | ${e.location}` : ''}${e.url ? ` ⟨${e.url}⟩` : ''}`).join('\n')
    return { text, ev }
  }
  return { text: toText(r.body, r.final).slice(0, 200000), ev: jsonLdEvents(r.body) }
}

const status = {}
for (const [name, spec] of Object.entries(cfg.urls)) {
  const src = typeof spec === 'string' ? { url: spec } : spec
  const minDates = src.minDates ?? 3
  const healthy = r => r && r.http < 400 && r.text.length >= 1500 && r.dates >= minDates
  let r = null, err = null, via = 'fetch'
  if (!src.render) {
    try {
      const f = await plainFetch(src.url)
      const p = parse(f)
      r = { ...f, ...p, dates: countDates(p.text) + p.ev.length }
    } catch (e) { err = String(e.message || e) }
  }
  if (!healthy(r)) {
    try {
      const f = await browserFetch(src.url)
      const p = parse(f)
      const b = { ...f, ...p, dates: countDates(p.text) + p.ev.length }
      // Keep the browser copy if it is better than what the plain fetch got.
      if (!r || healthy(b) || b.text.length > r.text.length) { r = b; via = 'browser'; err = null }
    } catch (e) { if (!r) err = `${err ? err + '; ' : ''}browser: ${e.message || e}` }
  }
  const ok = healthy(r)
  const streak = ok ? 0 : ((prev[name]?.failStreak) || 0) + 1
  const base = { url: src.url, via, ok, failStreak: streak, ...(src.critical ? { critical: true } : {}) }
  if (r) {
    fs.writeFileSync(path.join(OUT, `${name}.txt`), `SOURCE ${r.final}\nFETCHED ${new Date().toISOString()}\nHTTP ${r.http}\nVIA ${via}\n\n${r.text}\n`)
    if (r.ev.length) fs.writeFileSync(path.join(OUT, `${name}.events.json`), JSON.stringify(r.ev, null, 1).slice(0, 400000))
    status[name] = { ...base, final: r.final, http: r.http, chars: r.text.length, dates: r.dates, structuredEvents: r.ev.length }
  } else {
    status[name] = { ...base, error: err }
  }
  const level = ok ? 'notice' : (src.critical ? 'error' : 'warning')
  console.log(`::${level}::${CITY}/${name} ${ok ? 'ok' : 'FAILING'} via ${via} ${r ? `${r.http} ${r.text.length} chars, ${r.dates} dates, ${r.ev.length} structured` : err}${streak > 1 ? ` (failing ${streak} runs in a row)` : ''}`)
}
if (browser) await browser.close()
if (!HEALTH_ONLY) fs.writeFileSync(path.join(OUT, '_status.json'), JSON.stringify({ fetched: new Date().toISOString(), status }, null, 1))

// Rebuild the cross-city health summary from every city's _status.json.
// Run once after all cities with: node scripts/fetch-event-sources.mjs --health
if (HEALTH_ONLY) {
const health = { generated: new Date().toISOString(), cities: {} }
for (const dir of fs.readdirSync('events/raw', { withFileTypes: true })) {
  if (!dir.isDirectory()) continue
  try {
    const s = JSON.parse(fs.readFileSync(path.join('events/raw', dir.name, '_status.json'), 'utf8'))
    const all = Object.entries(s.status)
    const failing = all.filter(([, v]) => !v.ok).map(([k, v]) => ({
      source: k, url: v.url, failStreak: v.failStreak, critical: !!v.critical,
      why: v.error || `HTTP ${v.http}, ${v.chars} chars, ${v.dates} dates`,
    })).sort((a, b) => (b.critical - a.critical) || (b.failStreak - a.failStreak))
    health.cities[dir.name] = {
      fetched: s.fetched, sources: all.length, ok: all.length - failing.length,
      criticalFailing: failing.filter(f => f.critical).map(f => f.source),
      repeatedFailing: failing.filter(f => f.failStreak >= 2).map(f => f.source),
      failing,
    }
  } catch {}
}
fs.writeFileSync('events/raw/_health.json', JSON.stringify(health, null, 1))
}
