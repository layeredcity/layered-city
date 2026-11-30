// Static map images for social reels, from Mapbox (same style as the app).
// data/reels/run: one "slug|lon|lat" per line. Writes, per slug,
// data/reels/<slug>-wide.png (the region) and data/reels/<slug>-close.png
// (the streets around the pin), each 1080x1280 at 2x.
import fs from 'node:fs'
const T = process.env.VITE_MAPBOX_TOKEN
const style = 'mapbox/streets-v12'
const lines = fs.readFileSync('data/reels/run', 'utf8').split('\n').filter(l => l.includes('|'))
for (const l of lines) {
  const [slug, lon, lat] = l.split('|').map(s => s.trim())
  for (const [name, zoom] of [['wide', 4.6], ['mid', 10.5], ['close', 15.2]]) {
    const url = `https://api.mapbox.com/styles/v1/${style}/static/${lon},${lat},${zoom},0/540x640@2x?access_token=${T}&logo=false&attribution=false`
    const r = await fetch(url, { headers: { Referer: 'https://layeredcity.com/' } })
    if (!r.ok) { console.log(`::error::${slug} ${name}: ${r.status} ${(await r.text()).slice(0, 200)}`); continue }
    fs.writeFileSync(`data/reels/${slug}-${name}.png`, Buffer.from(await r.arrayBuffer()))
    console.log(`::notice::${slug}-${name}.png`)
  }
}
