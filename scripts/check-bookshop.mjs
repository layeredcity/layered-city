// Checks which book ISBNs have a page on Bookshop.org (US). Bookshop doesn't
// carry every edition (UK printings especially), and a link to a missing ISBN
// is a 404. Writes src/data/bookshop-missing.json: the ISBNs with no page, so
// the app links those books to a Bookshop search by title and author instead.
// Bookshop's site turns away requests from GitHub's servers, so this asks its
// image server instead: every book Bookshop sells has a cover at
// images-us.bookshop.org/ingram/<isbn>.jpg, and a missing ISBN has none.
// One request a second.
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
// Known answers first, to be sure the image server still works this way.
for (const [isbn, want] of [['9781250081568', 200], ['9781844089185', 404]]) {
  const r = await fetch(`https://images-us.bookshop.org/ingram/${isbn}.jpg?height=100`)
  console.log(`check ${isbn}: ${r.status} (want ${want})`)
  if (r.status !== want) { console.log('The image server answers differently than expected; not writing.'); process.exit(1) }
}

const missing = [], unknown = []
const sleep = ms => new Promise(r => setTimeout(r, ms))
for (const [isbn, title] of isbns) {
  let status = 0
  for (let attempt = 0; attempt < 3 && !status; attempt++) {
    try {
      const r = await fetch(`https://images-us.bookshop.org/ingram/${isbn}.jpg?height=100`, { redirect: 'follow', headers: { 'User-Agent': 'LayeredCity link check (layeredcity.com)' } })
      status = r.status
      await r.body?.cancel()
    } catch { await sleep(3000) }
  }
  if (status === 404) { missing.push(isbn); console.log(`404 ${isbn} ${title}`) }
  else if (status !== 200) { unknown.push(isbn); console.log(`${status || 'error'} ${isbn} ${title}`) }
  await sleep(1000)
}
console.log(`${missing.length} missing, ${unknown.length} unknown`)
// If Bookshop blocked us (nothing came back 200 or 404), keep the old list.
if (unknown.length > isbns.size / 2) { console.log('Too many unknown results; not writing.'); process.exit(1) }
writeFileSync('src/data/bookshop-missing.json', JSON.stringify({ checked: new Date().toISOString().slice(0, 10), missing: missing.sort() }, null, 1) + '\n')
