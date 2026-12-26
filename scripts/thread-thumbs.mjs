// Small copies of each thread's cover photo (and each city history's), bundled
// with the site and the iOS app so lists, the city page's history card, and
// saved items show a picture straight away instead of waiting for the full
// photo from the website. 320px wide WebP, named by the source photo, so a
// changed photo gets a new file. Writes public/thread-thumbs/ and
// src/data/thread-thumbs.json ({ "<photo key>": "/thread-thumbs/<file>" }).
// Run: node scripts/thread-thumbs.mjs (also runs after fetch-thread-photos).
import sharp from 'sharp'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const threads = JSON.parse(readFileSync('src/data/threads.json', 'utf8'))
const photos = JSON.parse(readFileSync('src/data/thread-photos.json', 'utf8'))
const OUT = 'public/thread-thumbs'
mkdirSync(OUT, { recursive: true })
const list = Array.isArray(threads) ? threads : Object.values(threads)
const keys = [...new Set(list.map(t => t.image).filter(k => photos[k]?.src))]
const map = {}
let bytes = 0
for (const key of keys) {
  const src = path.join('public', photos[key].src)
  if (!existsSync(src)) { console.warn('missing', src); continue }
  const file = path.basename(photos[key].src, path.extname(photos[key].src)) + '-320.webp'
  const out = path.join(OUT, file)
  if (!existsSync(out)) await sharp(src).resize({ width: 320, withoutEnlargement: true }).webp({ quality: 62 }).toFile(out)
  bytes += readFileSync(out).length
  map[key] = '/thread-thumbs/' + file
}
// Drop thumbs no thread uses any more.
const keep = new Set(Object.values(map).map(p => path.basename(p)))
for (const f of readdirSync(OUT)) if (!keep.has(f)) rmSync(path.join(OUT, f))
writeFileSync('src/data/thread-thumbs.json', JSON.stringify(map, null, 1) + '\n')
console.log(`${keys.length} thumbs, ${(bytes / 1e6).toFixed(2)} MB`)
