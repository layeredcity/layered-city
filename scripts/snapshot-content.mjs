// Copies the site's Contentful content into the repo, so visitors never call
// Contentful (its free plan pauses delivery after 100,000 API calls a month).
//
// Writes, in the shape the app's mappers already read (utils/contentful.js):
//   public/content/cities.json             every city
//   public/content/stories/<cityId>.json   each city's stories
//   public/content/foods/<cityId>.json     each city's dishes
//   public/content/thread-stories.json     the stories threads use (src/data/threads.json)
//   public/heroes/<city>-…webp             each city's hero image, large and thumbnail
//   data/content-meta.json                 what was copied, to tell when it changes
//
// A cheap check runs first (two API calls); the full copy (about a dozen calls)
// only runs when something in Contentful changed, or with FORCE=1.
// Needs VITE_CONTENTFUL_SPACE and VITE_CONTENTFUL_TOKEN (the read-only CDN token).
import fs from 'node:fs'
import crypto from 'node:crypto'

const SPACE = process.env.VITE_CONTENTFUL_SPACE, TOKEN = process.env.VITE_CONTENTFUL_TOKEN
if (!SPACE || !TOKEN) { console.log('::error::VITE_CONTENTFUL_SPACE / VITE_CONTENTFUL_TOKEN not set'); process.exit(1) }
const BASE = `https://cdn.contentful.com/spaces/${SPACE}/environments/master`
let calls = 0
async function get(path, params) {
  const q = new URLSearchParams({ access_token: TOKEN, ...params })
  for (let attempt = 0; ; attempt++) {
    calls++
    const r = await fetch(`${BASE}/${path}?${q}`)
    if (r.status === 429 && attempt < 5) { await new Promise(res => setTimeout(res, 2000 * (attempt + 1))); continue }
    if (!r.ok) throw new Error(`${path} ${r.status}: ${(await r.text()).slice(0, 300)}`)
    return r.json()
  }
}

// ---- 1. Has anything changed? ----
const META = 'data/content-meta.json'
const old = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : {}
const [le, la] = await Promise.all([
  get('entries', { limit: 1, order: '-sys.updatedAt', select: 'sys.id,sys.updatedAt' }),
  get('assets', { limit: 1, order: '-sys.updatedAt', select: 'sys.id,sys.updatedAt' }),
])
const stamp = { entries: le.total, entryUpdated: le.items[0]?.sys.updatedAt, assets: la.total, assetUpdated: la.items[0]?.sys.updatedAt }
const same = JSON.stringify(stamp) === JSON.stringify(old.stamp)
if (same && !process.env.FORCE) { console.log('::notice::Contentful unchanged; nothing to copy'); process.exit(0) }

// ---- 2. Copy everything, resolving linked entries and assets ----
async function all(contentType, pageSize) {
  const items = [], entries = {}, assets = {}
  for (let skip = 0; ; ) {
    const res = await get('entries', { content_type: contentType, limit: pageSize, skip, include: 2, order: 'sys.createdAt' })
    items.push(...res.items)
    for (const e of res.includes?.Entry || []) entries[e.sys.id] = e
    for (const a of res.includes?.Asset || []) assets[a.sys.id] = a
    skip += res.items.length
    if (!res.items.length || skip >= res.total) break
  }
  return { items, entries, assets }
}
const isLink = v => v && typeof v === 'object' && v.sys?.type === 'Link'
// An asset becomes just its URL; a linked entry just its ID, unless named here.
function prune(item, { entries, assets }, keepLinked = {}) {
  const asset = l => { const a = assets[l.sys.id]; const url = a?.fields?.file?.url; return url ? { sys: { id: l.sys.id }, fields: { file: { url } } } : null }
  const out = { sys: { id: item.sys.id, updatedAt: item.sys.updatedAt }, fields: {} }
  for (const [k, v] of Object.entries(item.fields)) {
    const one = l => {
      if (!isLink(l)) return l
      if (l.sys.linkType === 'Asset') return asset(l)
      const keep = keepLinked[k]
      const e = entries[l.sys.id]
      if (!keep || !e) return { sys: { id: l.sys.id } }
      const f = {}
      for (const kk of keep) {
        const vv = e.fields[kk]
        f[kk] = isLink(vv) && vv.sys.linkType === 'Asset' ? asset(vv) : vv
      }
      return { sys: { id: l.sys.id }, fields: f }
    }
    out.fields[k] = Array.isArray(v) ? v.map(one) : one(v)
  }
  return out
}
const write = (p, o) => { fs.mkdirSync(p.replace(/\/[^/]+$/, ''), { recursive: true }); fs.writeFileSync(p, JSON.stringify(o)) }

const C = await all('city', 200)
const cities = C.items.map(i => prune(i, C)).sort((a, b) => (a.fields.cityName || '').localeCompare(b.fields.cityName || ''))

// Hero images: our own copies, so they aren't served from Contentful either.
const slug = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
fs.mkdirSync('public/heroes', { recursive: true })
const keep = new Set()
for (const c of cities) {
  const url = c.fields.cityHeroImage?.fields?.file?.url
  if (!url) continue
  const h = crypto.createHash('sha1').update(url).digest('hex').slice(0, 8)
  for (const [kind, q] of [['large', 'w=840&h=560'], ['thumb', 'w=192&h=192']]) {
    const file = `${slug(c.fields.cityName)}-${kind}-${h}.webp`
    keep.add(file)
    if (!fs.existsSync(`public/heroes/${file}`)) {
      const r = await fetch(`https:${url}?${q}&fit=fill&fm=webp&q=78`)
      if (!r.ok) { console.log(`::warning::hero ${c.fields.cityName}: ${r.status}`); continue }
      fs.writeFileSync(`public/heroes/${file}`, Buffer.from(await r.arrayBuffer()))
      console.log(`::notice::hero ${file}`)
    }
    c.fields[kind === 'large' ? '_heroLarge' : '_heroThumb'] = `/heroes/${file}`
  }
}
for (const f of fs.readdirSync('public/heroes')) if (!keep.has(f)) fs.rmSync(`public/heroes/${f}`)
write('public/content/cities.json', { items: cities })

const S = await all('story', 300)
const CHANNEL = ['channelName', 'mediaType', 'channelIcon']
const stories = S.items.map(i => prune(i, S, { channel: CHANNEL, categories: ['name', 'categoryName'] }))
const byCity = {}
for (const s of stories) {
  const id = s.fields.relatedCity?.sys?.id
  if (id) (byCity[id] ||= []).push(s)
}
fs.rmSync('public/content/stories', { recursive: true, force: true })
for (const c of cities) write(`public/content/stories/${c.sys.id}.json`, { items: byCity[c.sys.id] || [] })

const threads = JSON.parse(fs.readFileSync('src/data/threads.json', 'utf8'))
const want = new Set(threads.flatMap(t => t.chapters.flatMap(ch => ch.stories)))
write('public/content/thread-stories.json', { items: stories.filter(s => want.has(s.sys.id)) })

const F = await all('food', 500)
const foods = F.items.map(i => prune(i, F))
const foodByCity = {}
for (const f of foods) { const id = f.fields.relatedCity?.sys?.id; if (id) (foodByCity[id] ||= []).push(f) }
fs.rmSync('public/content/foods', { recursive: true, force: true })
for (const c of cities) write(`public/content/foods/${c.sys.id}.json`, { items: foodByCity[c.sys.id] || [] })

fs.writeFileSync(META, JSON.stringify({ stamp, copied: new Date().toISOString(), cities: cities.length, stories: stories.length, foods: foods.length, calls }, null, 1) + '\n')
console.log(`::notice::Copied ${cities.length} cities, ${stories.length} stories, ${foods.length} dishes in ${calls} API calls`)
