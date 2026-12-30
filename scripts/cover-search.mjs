// Looks for covers for the stories listed in data/cover-pass/gaps.json
// ([{id, type, city, title, creator, isbn?}]), without Contentful access.
// Writes data/cover-pass/search.json and candidate thumbnails to
// data/cover-pass/thumbs/ for review; picks then go to the cover pass (apply).
import fs from 'node:fs/promises'
const UA = { 'User-Agent': 'LayeredCityCoverPass/1.0 (https://layeredcity.com)' }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const getJson = async url => { try { const r = await fetch(url, { headers: UA }); return r.ok ? await r.json() : null } catch { return null } }
async function imageOk(url) { try { const r = await fetch(url, { headers: UA, redirect: 'follow' }); if (!r.ok) return 0; const b = Buffer.from(await r.arrayBuffer()); return b.length > 1500 ? b : 0 } catch { return 0 } }
const gaps = JSON.parse(await fs.readFile('data/cover-pass/gaps.json', 'utf8'))
await fs.mkdir('data/cover-pass/thumbs', { recursive: true })
const out = []
for (const g of gaps) {
  const cands = []
  if (g.type === 'music') {
    const last = (g.creator || '').split(/[&,]/)[0].trim()
    for (const term of [`${g.creator || ''} ${g.title}`, `${last} ${g.title.replace(/\(.*?\)|“.*?”/g, '').split(':')[0]}`, g.title, last]) {
      for (const entity of ['song', 'album']) {
        const d = await getJson(`https://itunes.apple.com/search?media=music&entity=${entity}&limit=5&term=${encodeURIComponent(term)}`)
        for (const r of d?.results || []) {
          const url = r.artworkUrl100?.replace('100x100bb', '600x600bb')
          if (url && !cands.some(x => x.url === url)) cands.push({ src: 'itunes-' + entity, label: `${r.artistName} — ${r.trackName || ''} (${r.collectionName}, ${r.releaseDate?.slice(0, 4)})`, url })
        }
        await sleep(500)
      }
      if (cands.length >= 5) break
    }
  } else {
    if (g.isbn) { const u = `https://covers.openlibrary.org/b/isbn/${g.isbn}-L.jpg?default=false`; if (await imageOk(u)) cands.push({ src: 'ol-isbn', label: g.isbn, url: u }) }
    const ol = await getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(`${g.title} ${g.creator || ''}`)}&fields=title,author_name,cover_i,first_publish_year,language&limit=6`)
    for (const d of ol?.docs || []) if (d.cover_i) cands.push({ src: 'openlibrary', label: `${d.title} — ${(d.author_name || []).join(', ')} (${d.first_publish_year}; ${(d.language || []).slice(0, 4).join(',')})`, url: `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` })
    const q = `intitle:${g.title.split(':')[0]}${g.creator ? ' inauthor:' + g.creator.split(/[ &,]/).filter(Boolean).pop() : ''}`
    const gb = await getJson(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=6&printType=books`)
    for (const v of gb?.items || []) { const il = v.volumeInfo?.imageLinks; if (il?.thumbnail) cands.push({ src: 'googlebooks', label: `${v.volumeInfo.title} — ${(v.volumeInfo.authors || []).join(', ')} (${v.volumeInfo.publishedDate}; ${v.volumeInfo.language})`, url: il.thumbnail.replace('http://', 'https://').replace('&edge=curl', '').replace('zoom=1', 'zoom=2') }) }
  }
  const row = { ...g, candidates: [] }
  for (const [i, c] of cands.slice(0, 8).entries()) {
    const b = await imageOk(c.url); if (!b) continue
    const file = `data/cover-pass/thumbs/${g.id}-${i}.jpg`; await fs.writeFile(file, b)
    row.candidates.push({ ...c, file, bytes: b.length })
  }
  out.push(row)
}
await fs.writeFile('data/cover-pass/search.json', JSON.stringify(out, null, 1))
console.log(`::notice::${out.length} gaps, ${out.filter(r => r.candidates.length).length} with candidates`)
