// Static map images for social reels, from Mapbox (same style as the app).
// data/reels/run: one "slug|lon|lat|File:Commons_photo.jpg" per line (photo optional). Writes, per slug,
// data/reels/<slug>-wide.png (the region) and data/reels/<slug>-close.png
// (the streets around the pin), each 1080x1920 at 2x.
import fs from 'node:fs'
const T = process.env.VITE_MAPBOX_TOKEN
const style = 'mapbox/streets-v12'
const lines = fs.readFileSync('data/reels/run', 'utf8').split('\n').filter(l => l.includes('|'))
for (const l of lines) {
  const [slug, lon, lat, photo] = l.split('|').map(s => s.trim())
  if (photo) {
    // A large copy of a Wikimedia Commons file, e.g. "File:Berlin_reichstag_west_panorama_2.jpg".
    const u = `https://commons.wikimedia.org/w/index.php?title=Special:FilePath/${encodeURIComponent(photo.replace(/^File:/, ''))}&width=4000`
    const r = await fetch(u, { headers: { 'User-Agent': 'LayeredCityReels/1.0 (https://layeredcity.com)' } })
    if (r.ok) { fs.writeFileSync(`data/reels/${slug}-photo.jpg`, Buffer.from(await r.arrayBuffer())); console.log(`::notice::${slug}-photo.jpg`) }
    else console.log(`::error::${slug} photo: ${r.status}`)
    // Its author and license, for the on-screen credit.
    const m = await (await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=extmetadata&titles=${encodeURIComponent('File:' + photo.replace(/^File:/, ''))}`, { headers: { 'User-Agent': 'LayeredCityReels/1.0 (https://layeredcity.com)' } })).json()
    const md = Object.values(m.query?.pages || {})[0]?.imageinfo?.[0]?.extmetadata || {}
    const strip = h => (h || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    fs.writeFileSync(`data/reels/${slug}-photo.json`, JSON.stringify({ file: photo, artist: strip(md.Artist?.value), license: md.LicenseShortName?.value || '' }, null, 1) + '\n')
  }
  for (const [name, zoom] of [['wide', 4.6], ['mid', 10.5], ['close', 15.2]]) {
    const url = `https://api.mapbox.com/styles/v1/${style}/static/${lon},${lat},${zoom},0/540x960@2x?access_token=${T}&logo=false&attribution=false`
    const r = await fetch(url, { headers: { Referer: 'https://layeredcity.com/' } })
    if (!r.ok) { console.log(`::error::${slug} ${name}: ${r.status} ${(await r.text()).slice(0, 200)}`); continue }
    fs.writeFileSync(`data/reels/${slug}-${name}.png`, Buffer.from(await r.arrayBuffer()))
    console.log(`::notice::${slug}-${name}.png`)
  }
}
