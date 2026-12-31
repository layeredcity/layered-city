// Fills in goodreadsRating for books that have none. For each book story
// without a rating, searches Goodreads (by ISBN first, then title and author),
// takes the average rating of the matching book, and with "apply" writes it
// to Contentful and republishes. data/patch/run-goodreads: "dry-run" or
// "apply". Log: data/patch/goodreads-log.json.
import fs from 'node:fs/promises'
const TOKEN = process.env.CONTENTFUL_MANAGEMENT_TOKEN
const base = 'https://api.contentful.com/spaces/yl6xhrcd616q/environments/master'
const L = 'en-US'
const sleep = ms => new Promise(r => setTimeout(r, ms))
const UA = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', 'Accept-Language': 'en-US,en;q=0.9' }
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
const surname = a => norm((a || '').replace(/\(.*?\)/g, '').split(/,|&| and /)[0]).split(' ').pop()
async function page(url) { try { const r = await fetch(url, { headers: UA, redirect: 'follow' }); return { url: r.url, status: r.status, html: r.ok ? await r.text() : '' } } catch (e) { return { url, status: 0, html: '' } } }
// A book page: rating from its JSON-LD.
function bookPage(html) {
  const m = html.match(/"aggregateRating":\{[^}]*"ratingValue":([\d.]+)[^}]*"ratingCount":(\d+)/) || html.match(/"ratingValue":([\d.]+).*?"ratingCount":(\d+)/s)
  const t = html.match(/<h1[^>]*data-testid="bookTitle"[^>]*>([^<]+)</)?.[1] || html.match(/<title>([^<]+)<\/title>/)?.[1]
  return m ? { rating: +m[1], count: +m[2], title: t?.trim() } : null
}
// Search results: rows of title, author, and "x.xx avg rating — n ratings".
function searchRows(html) {
  return html.split('itemtype="http://schema.org/Book"').slice(1).map(row => ({
    title: row.match(/itemprop=['"]name['"][^>]*>([^<]+)</)?.[1]?.trim(),
    author: row.match(/class="authorName"[\s\S]*?itemprop="name">([^<]+)</)?.[1]?.trim(),
    rating: +(row.match(/([\d.]+) avg rating/)?.[1] || 0),
    count: +((row.match(/([\d,]+) ratings?/)?.[1] || '0').replace(/,/g, '')),
  }))
}
const mode = (await fs.readFile('data/patch/run-goodreads', 'utf8')).trim().split(/\s/)[0]
const books = (await all('/entries?content_type=story&fields.mediaType=book')).filter(e => !e.fields.goodreadsRating?.[L] && e.sys.publishedVersion)
const log = []
for (const e of books) {
  const f = e.fields, title = f.storyTitle?.[L], author = f.creatorName?.[L], isbn = f.isbnNumber?.[L]
  const row = { id: e.sys.id, title, author, isbn }
  let hit = null
  if (isbn) {
    const p = await page(`https://www.goodreads.com/search?q=${encodeURIComponent(isbn)}`)
    row.isbnStatus = p.status
    if (/\/book\/show\//.test(p.url)) { const b = bookPage(p.html); if (b) hit = { ...b, via: 'isbn', url: p.url.split('?')[0] } }
    await sleep(1500)
  }
  if (!hit) {
    const q = `${title.split(':')[0]} ${author || ''}`.trim()
    const p = await page(`https://www.goodreads.com/search?q=${encodeURIComponent(q)}`)
    row.searchStatus = p.status
    const sur = surname(author), t0 = norm(title.split(':')[0])
    const rows = searchRows(p.html).filter(r => r.rating && (!sur || norm(r.author).includes(sur)) && (norm(r.title).includes(t0) || t0.includes(norm(r.title).split(' (')[0])))
    rows.sort((a, b) => b.count - a.count)
    if (rows[0]) hit = { ...rows[0], via: 'search' }
    else if (/\/book\/show\//.test(p.url)) { const b = bookPage(p.html); if (b) hit = { ...b, via: 'search-redirect' } }
    await sleep(1500)
  }
  if (!hit) { row.status = 'not found'; log.push(row); continue }
  row.found = hit
  if (mode !== 'apply') { row.status = 'would set'; log.push(row); continue }
  try {
    const cur = await cma(`/entries/${e.sys.id}`)
    const wasPublished = !!cur.sys.publishedVersion && cur.sys.version === cur.sys.publishedVersion + 1
    cur.fields.goodreadsRating = { [L]: Math.round(hit.rating * 100) / 100 }
    const saved = await cma(`/entries/${e.sys.id}`, { method: 'PUT', headers: { 'X-Contentful-Version': String(cur.sys.version) }, body: JSON.stringify({ fields: cur.fields }) })
    if (wasPublished) await cma(`/entries/${e.sys.id}/published`, { method: 'PUT', headers: { 'X-Contentful-Version': String(saved.sys.version) } })
    row.status = wasPublished ? 'set and republished' : 'set (left as draft: had unpublished changes)'
  } catch (err) { row.status = 'error'; row.error = err.message }
  log.push(row)
}
await fs.writeFile('data/patch/goodreads-log.json', JSON.stringify(log, null, 1) + '\n')
const c = {}; for (const r of log) c[r.status] = (c[r.status] || 0) + 1
console.log(`::notice::${books.length} books without a rating: ${JSON.stringify(c)}`)
