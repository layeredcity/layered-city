// Replaces Overcast links on podcast stories with Apple Podcasts (Dec 2026:
// the app links only to Spotify and Apple Podcasts). For each story whose
// mediaUrl or secondaryUrl is an overcast.fm link:
//   - if the other link is Apple Podcasts, that becomes the mediaUrl;
//   - otherwise the episode is looked up in the iTunes Search API by show name
//     and title, and its Apple Podcasts page becomes the mediaUrl.
// Any remaining Overcast link is removed. Entries that were published are
// republished. data/patch/run-drop-overcast: "dry-run" or "apply".
// Log: data/patch/drop-overcast-log.json.
import fs from 'node:fs/promises'
const TOKEN = process.env.CONTENTFUL_MANAGEMENT_TOKEN
const base = 'https://api.contentful.com/spaces/yl6xhrcd616q/environments/master'
const L = 'en-US'
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function cma(path, opts = {}) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(base + path, { ...opts, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/vnd.contentful.management.v1+json', ...(opts.headers || {}) } })
    if (r.status === 429) { await sleep(1000 * (i + 1)); continue }
    const body = r.status === 204 ? null : await r.json().catch(() => null)
    if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path}: ${r.status} ${JSON.stringify(body)?.slice(0, 300)}`)
    await sleep(120); return body
  }
  throw new Error('rate limited')
}
async function all(path) { const out = []; for (let skip = 0; ; skip += 100) { const d = await cma(`${path}&limit=100&skip=${skip}`); out.push(...d.items); if (skip + 100 >= d.total) break } return out }
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'"“”]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
const mode = (await fs.readFile('data/patch/run-drop-overcast', 'utf8')).trim().split(/\s/)[0]
const channels = Object.fromEntries((await all('/entries?content_type=channel')).map(c => [c.sys.id, c.fields.channelName?.[L]]))
const stories = (await all('/entries?content_type=story')).filter(e => /overcast\.fm/.test(e.fields.mediaUrl?.[L] || '') || /overcast\.fm/.test(e.fields.secondaryUrl?.[L] || ''))
const log = []
for (const e of stories) {
  const f = e.fields, m = f.mediaUrl?.[L] || '', s = f.secondaryUrl?.[L] || ''
  const title = f.storyTitle?.[L], show = channels[f.channel?.[L]?.sys?.id] || null
  const row = { id: e.sys.id, title, show, before: { mediaUrl: m, secondaryUrl: s } }
  let apple = [m, s].find(u => /apple\.com|itunes/.test(u))
  // Our story titles are rewritten, so get the episode's real title from its
  // Overcast page first.
  let epTitle = title
  const oc = [m, s].find(u => /overcast\.fm/.test(u))
  if (!apple && oc) {
    const html = await fetch(oc, { headers: { 'User-Agent': 'Mozilla/5.0' } }).then(r => r.ok ? r.text() : '').catch(() => '')
    const t = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1] || html.match(/<title>([^<]+)<\/title>/)?.[1]
    if (t) { epTitle = t.replace(/&mdash;/g, '—').replace(/&rsquo;|&lsquo;|&#0?39;|&#x27;/g, "'").replace(/&ldquo;|&rdquo;|&quot;/g, '"').replace(/&amp;/g, '&').split(' — ')[0].trim(); row.episode = epTitle }
  }
  if (!apple) {
    const d = await fetch(`https://itunes.apple.com/search?media=podcast&entity=podcastEpisode&limit=50&term=${encodeURIComponent(epTitle)}`).then(r => r.ok ? r.json() : null).catch(() => null)
    await sleep(600)
    const hits = (d?.results || []).filter(r => !show || norm(r.collectionName) === norm(show) || norm(r.collectionName).includes(norm(show)) || norm(show).includes(norm(r.collectionName)))
    const exact = hits.find(r => norm(r.trackName) === norm(epTitle)) || hits.find(r => norm(r.trackName).includes(norm(epTitle)) || norm(epTitle).includes(norm(r.trackName)))
    if (exact) { apple = exact.trackViewUrl.split('&uo=')[0]; row.match = `${exact.collectionName} — ${exact.trackName}` }
  }
  if (!apple && show) { apple = `https://podcasts.apple.com/us/search?term=${encodeURIComponent(`${show} ${epTitle}`)}`; row.match = 'search link' }
  if (!apple) { row.status = 'no Apple link found'; log.push(row); continue }
  const after = { mediaUrl: apple, secondaryUrl: /overcast\.fm/.test(s) || s === apple ? '' : s }
  row.after = after
  if (mode !== 'apply') { row.status = 'would change'; log.push(row); continue }
  try {
    const cur = await cma(`/entries/${e.sys.id}`)
    const wasPublished = !!cur.sys.publishedVersion && cur.sys.version === cur.sys.publishedVersion + 1
    cur.fields.mediaUrl = { [L]: after.mediaUrl }
    if (after.secondaryUrl) cur.fields.secondaryUrl = { [L]: after.secondaryUrl }; else delete cur.fields.secondaryUrl
    const saved = await cma(`/entries/${e.sys.id}`, { method: 'PUT', headers: { 'X-Contentful-Version': String(cur.sys.version) }, body: JSON.stringify({ fields: cur.fields }) })
    if (wasPublished) await cma(`/entries/${e.sys.id}/published`, { method: 'PUT', headers: { 'X-Contentful-Version': String(saved.sys.version) } })
    row.status = wasPublished ? 'changed and republished' : 'changed (draft)'
  } catch (err) { row.status = 'error'; row.error = err.message }
  log.push(row)
}
await fs.writeFile('data/patch/drop-overcast-log.json', JSON.stringify(log, null, 1) + '\n')
const c = {}; for (const r of log) c[r.status] = (c[r.status] || 0) + 1
console.log(`::notice::${JSON.stringify(c)}`)
