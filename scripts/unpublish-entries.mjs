// Unpublishes Contentful entries (they stay in Contentful as drafts and can be
// republished). data/patch/run-unpublish: one entry id per line; anything after
// a "|" or "#" is a note. Log: data/patch/unpublish-log.json.
// Runs from .github/workflows/unpublish-entries.yml with CONTENTFUL_MANAGEMENT_TOKEN.
import fs from 'node:fs/promises'
const TOKEN = process.env.CONTENTFUL_MANAGEMENT_TOKEN
const base = 'https://api.contentful.com/spaces/yl6xhrcd616q/environments/master'
async function cma(path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/vnd.contentful.management.v1+json', ...(opts.headers || {}) } })
  const body = r.status === 204 ? null : await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path}: ${r.status} ${JSON.stringify(body)?.slice(0, 300)}`)
  return body
}
const ids = (await fs.readFile('data/patch/run-unpublish', 'utf8')).split('\n')
  .map(l => l.split(/[|#]/)[0].trim()).filter(Boolean)
const log = []
for (const id of ids) {
  try {
    const e = await cma(`/entries/${id}`)
    const title = e.fields.storyTitle?.['en-US']
    if (!e.sys.publishedVersion) { log.push({ id, title, status: 'already unpublished' }); continue }
    await cma(`/entries/${id}/published`, { method: 'DELETE', headers: { 'X-Contentful-Version': String(e.sys.version) } })
    log.push({ id, title, status: 'unpublished' })
  } catch (err) { log.push({ id, status: 'error', error: err.message }) }
}
await fs.writeFile('data/patch/unpublish-log.json', JSON.stringify(log, null, 1) + '\n')
console.log(JSON.stringify(log))
