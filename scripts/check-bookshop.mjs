// Checks which book ISBNs have a page on Bookshop.org (US). Bookshop doesn't
// carry every edition (UK printings especially), and a link to a missing ISBN
// is a 404. Writes src/data/bookshop-missing.json: the ISBNs with no page, so
// the app links those books to a Bookshop search by title and author instead.
// One request every 1.5 seconds; only product pages, which robots.txt allows.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const isbns = new Map()
for (const f of readdirSync('public/content/stories')) {
  const j = JSON.parse(readFileSync(`public/content/stories/${f}`, 'utf8'))
  for (const it of j.items || []) {
    const raw = it.fields?.isbnNumber
    if (!raw) continue
    const isbn = String(raw).replace(/[^0-9Xx]/g, '')
    if (isbn) isbns.set(isbn, it.fields.storyTitle)
  }
}
console.log(`${isbns.size} ISBNs`)

const missing = [], unknown = []
const sleep = ms => new Promise(r => setTimeout(r, ms))
for (const [isbn, title] of isbns) {
  let status = 0
  for (let attempt = 0; attempt < 3 && !status; attempt++) {
    try {
      const r = await fetch(`https://bookshop.org/book/${isbn}`, { redirect: 'follow', headers: { 'User-Agent': 'LayeredCity link check (layeredcity.com)' } })
      status = r.status
      await r.body?.cancel()
    } catch { await sleep(3000) }
  }
  if (status === 404) { missing.push(isbn); console.log(`404 ${isbn} ${title}`) }
  else if (status !== 200) { unknown.push(isbn); console.log(`${status || 'error'} ${isbn} ${title}`) }
  await sleep(1500)
}
console.log(`${missing.length} missing, ${unknown.length} unknown`)
// If Bookshop blocked us (nothing came back 200 or 404), keep the old list.
if (unknown.length > isbns.size / 2) { console.log('Too many unknown results; not writing.'); process.exit(1) }
writeFileSync('src/data/bookshop-missing.json', JSON.stringify({ checked: new Date().toISOString().slice(0, 10), missing: missing.sort() }, null, 1) + '\n')
