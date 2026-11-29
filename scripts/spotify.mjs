// Spotify playlists for each city's Music list, built from Contentful.
//
//   MODE=auth CODE=<code from the sign-in redirect> node scripts/spotify.mjs
//     Swaps the one-time code for a refresh token and saves it to
//     data/spotify/token.enc, encrypted with the client secret.
//   MODE=playlists node scripts/spotify.mjs
//     For each city in data/spotify/run (one per line; "City|rebuild" replaces
//     the tracks of an existing playlist it made), finds every song on Spotify,
//     creates a public playlist (or reuses the one it made before), adds the
//     tracks in the app's order, and sets the city's musicPlaylistSpotify in
//     Contentful. Cities whose playlist link points elsewhere (made by hand)
//     are skipped. Log: data/spotify/log.json; playlist ids: data/spotify/playlists.json.
//
// Runs from .github/workflows/spotify.yml with SPOTIFY_CLIENT_ID,
// SPOTIFY_CLIENT_SECRET and CONTENTFUL_MANAGEMENT_TOKEN.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { slugify } from '../src/utils/slugify.js'
const ID = process.env.SPOTIFY_CLIENT_ID, SECRET = process.env.SPOTIFY_CLIENT_SECRET
const REDIRECT = 'https://layeredcity.com/'
const TOKEN_FILE = 'data/spotify/token.enc'
const key = crypto.createHash('sha256').update(SECRET || '').digest()
const enc = s => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', key, iv); const b = Buffer.concat([c.update(s, 'utf8'), c.final()]); return [iv, c.getAuthTag(), b].map(x => x.toString('base64')).join('.') }
const dec = s => { const [iv, tag, b] = s.split('.').map(x => Buffer.from(x, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', key, iv); d.setAuthTag(tag); return Buffer.concat([d.update(b), d.final()]).toString('utf8') }
const basic = 'Basic ' + Buffer.from(`${ID}:${SECRET}`).toString('base64')
async function tokenReq(params) {
  const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { Authorization: basic, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) })
  const j = await r.json(); if (!r.ok) throw new Error('token: ' + JSON.stringify(j)); return j
}
if (process.env.MODE === 'auth') {
  const code = (process.env.CODE || '').replace(/^.*[?&]code=/, '').replace(/&.*$/, '').trim()
  const j = await tokenReq({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT })
  fs.mkdirSync('data/spotify', { recursive: true }); fs.writeFileSync(TOKEN_FILE, enc(j.refresh_token))
  console.log('::notice::Saved refresh token (scopes: ' + j.scope + ')'); process.exit(0)
}

// --- playlists ---
const t = await tokenReq({ grant_type: 'refresh_token', refresh_token: dec(fs.readFileSync(TOKEN_FILE, 'utf8').trim()) })
if (t.refresh_token) fs.writeFileSync(TOKEN_FILE, enc(t.refresh_token))
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function sp(path, opts = {}) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(path.startsWith('http') ? path : 'https://api.spotify.com/v1' + path, { ...opts, headers: { Authorization: 'Bearer ' + t.access_token, 'Content-Type': 'application/json', ...(opts.headers || {}) } })
    if (r.status === 429) { await sleep(1000 * (+r.headers.get('retry-after') || 2)); continue }
    const j = r.status === 204 ? null : await r.json().catch(() => null)
    if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path}: ${r.status} ${JSON.stringify(j)?.slice(0, 300)}`)
    return j
  }
  throw new Error('rate limited')
}
const CMA = process.env.CONTENTFUL_MANAGEMENT_TOKEN, L = 'en-US'
const base = 'https://api.contentful.com/spaces/yl6xhrcd616q/environments/master'
async function cma(path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { Authorization: 'Bearer ' + CMA, 'Content-Type': 'application/vnd.contentful.management.v1+json', ...(opts.headers || {}) } })
  const j = r.status === 204 ? null : await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path}: ${r.status} ${JSON.stringify(j)?.slice(0, 300)}`)
  return j
}
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'"“”]/g, '').replace(/\(.*?\)|\[.*?\]|- .*remaster.*$/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
async function findTrack(title, artist) {
  const tries = [`track:"${title}" artist:"${artist}"`, `${title} ${artist}`, `${title.replace(/\s*[(:\[].*$/, '')} ${artist}`]
  for (const q of tries) {
    const r = await sp('/search?type=track&limit=10&q=' + encodeURIComponent(q))
    const items = r.tracks?.items || []
    const a = norm(artist).split(' ')[0], tt = norm(title).slice(0, 14)
    const hit = items.find(x => x.artists.some(y => norm(y.name).includes(a)) && (norm(x.name).includes(tt) || tt.includes(norm(x.name).slice(0, 10))))
    if (hit) return hit
  }
  return null
}
// Hand fixes: {"City|Artist – Title": "spotify:track:…"} picks a track; null leaves the song out.
const OVR = fs.existsSync('data/spotify/overrides.json') ? JSON.parse(fs.readFileSync('data/spotify/overrides.json', 'utf8')) : {}

// Cover: the city's hero photo, as a square JPEG under Spotify's 256 KB limit.
async function uploadCover(c, pid) {
  const assetId = c.fields.cityHeroImage?.[L]?.sys?.id
  if (!assetId) return 'no hero image'
  const a = await cma(`/assets/${assetId}`)
  const file = a.fields.file?.[L]?.url
  for (const [w, q] of [[640, 80], [640, 65], [500, 60], [400, 50], [300, 45]]) {
    const b = Buffer.from(await (await fetch(`https:${file}?w=${w}&h=${w}&fit=fill&fm=jpg&q=${q}`)).arrayBuffer())
    const b64 = b.toString('base64')
    if (b64.length < 250000) { await sp(`/playlists/${pid}/images`, { method: 'PUT', body: b64, headers: { 'Content-Type': 'image/jpeg' } }); return true }
  }
  return 'image too large'
}
const hasCustomCover = async pid => { const im = await sp(`/playlists/${pid}/images`); return !!(im && im.length && !/mosaic\.scdn\.co/.test(im[0].url)) }
const me = await sp('/me')
const ids = fs.existsSync('data/spotify/playlists.json') ? JSON.parse(fs.readFileSync('data/spotify/playlists.json', 'utf8')) : {}
if (process.env.MODE === 'covers') {
  const out = []
  for (const [city, pid] of Object.entries(ids)) {
    const r = { city }
    try {
      if (await hasCustomCover(pid)) { r.status = 'ok'; out.push(r); continue }
      const c = (await cma(`/entries?content_type=city&fields.cityName=${encodeURIComponent(city)}&limit=1`)).items[0]
      for (let i = 0; i < 3; i++) { r.upload = await uploadCover(c, pid); await sleep(8000); if (await hasCustomCover(pid)) { r.status = 'fixed'; break } }
      r.status ||= 'still missing'
    } catch (e) { r.status = String(e).slice(0, 200) }
    out.push(r)
  }
  fs.writeFileSync('data/spotify/covers-log.json', JSON.stringify(out, null, 1))
  console.log(JSON.stringify(out.filter(x => x.status !== 'ok')))
  process.exit(0)
}
const lines = fs.readFileSync('data/spotify/run', 'utf8').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
const log = { user: me.display_name, cities: [] }
for (const line of lines) {
  const [city, flag] = line.split('|').map(s => s.trim())
  const entry = { city, added: 0, missing: [], matched: [] }
  try {
    const c = (await cma(`/entries?content_type=city&fields.cityName=${encodeURIComponent(city)}&limit=1`)).items[0]
    if (!c) throw new Error('no such city')
    const current = c.fields.musicPlaylistSpotify?.[L] || ''
    if (current && !ids[city]) { entry.skipped = 'already has a playlist: ' + current; log.cities.push(entry); continue }
    const stories = []
    for (let skip = 0; ; skip += 100) {
      const p = await cma(`/entries?content_type=story&fields.relatedCity.sys.id=${c.sys.id}&fields.mediaType=music&limit=100&skip=${skip}`)
      stories.push(...p.items.filter(s => s.sys.publishedVersion)); if (skip + 100 >= p.total) break
    }
    // The app lists music oldest first.
    stories.sort((a, b) => (a.fields.releaseYear?.[L] ?? 9999) - (b.fields.releaseYear?.[L] ?? 9999))
    const uris = []
    for (const s of stories) {
      const title = s.fields.storyTitle?.[L], artist = s.fields.creatorName?.[L] || ''
      const ok = `${city}|${artist} – ${title}`
      if (ok in OVR) { if (OVR[ok]) { uris.push(OVR[ok]); entry.matched.push(`${artist} – ${title}  →  (override)`) } continue }
      const tr = await findTrack(title, artist)
      if (tr) { uris.push(tr.uri); entry.matched.push(`${artist} – ${title}  →  ${tr.artists.map(a => a.name).join(', ')} – ${tr.name}`) } else entry.missing.push(`${artist} – ${title}`)
      await sleep(150)
    }
    const meta = { name: `Layered City: ${city}`, description: `The guidebook companion for curious travelers in Europe. Curated and written by Ryan Nee. http://www.layeredcity.com/${slugify(city)}` }
    let pid = ids[city]
    if (!pid) {
      const body = JSON.stringify({ ...meta, public: true })
      // Spotify moved playlist creation to /me/playlists in 2026; try that first.
      let first
      const pl = await sp('/me/playlists', { method: 'POST', body }).catch(e => { first = e; return sp(`/users/${me.id}/playlists`, { method: 'POST', body }) }).catch(e => { throw new Error(`${first} | ${e}`) })
      pid = ids[city] = pl.id
      entry.created = true
    } else if (flag !== 'rebuild') { entry.skipped = 'playlist exists; use "City|rebuild" to refresh it'; log.cities.push(entry); continue }
    else await sp(`/playlists/${pid}`, { method: 'PUT', body: JSON.stringify(meta) })
    try { entry.cover = await uploadCover(c, pid) } catch (e) { entry.coverError = String(e).slice(0, 200) }
    const tb = JSON.stringify({ uris: uris.slice(0, 100) })
    await sp(`/playlists/${pid}/items`, { method: 'PUT', body: tb }).catch(() => sp(`/playlists/${pid}/tracks`, { method: 'PUT', body: tb }))
    entry.added = uris.length
    const url = `https://open.spotify.com/playlist/${pid}`
    entry.url = url
    if (current !== url) {
      c.fields.musicPlaylistSpotify = { [L]: url }
      const wasPublished = c.sys.publishedVersion && c.sys.version === c.sys.publishedVersion + 1
      const u = await cma(`/entries/${c.sys.id}`, { method: 'PUT', headers: { 'X-Contentful-Version': String(c.sys.version) }, body: JSON.stringify({ fields: c.fields }) })
      if (wasPublished) await cma(`/entries/${c.sys.id}/published`, { method: 'PUT', headers: { 'X-Contentful-Version': String(u.sys.version) } })
    }
  } catch (e) { entry.error = String(e) }
  log.cities.push(entry)
  fs.writeFileSync('data/spotify/playlists.json', JSON.stringify(ids, null, 1))
}
fs.writeFileSync('data/spotify/log.json', JSON.stringify(log, null, 1))
console.log(JSON.stringify(log.cities.map(c => [c.city, c.added, c.missing.length, c.skipped || c.error || c.url])))
