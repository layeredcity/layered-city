// Sets a text field on any Contentful entry by id and republishes it if it was
// published. data/patch/run-set-entry-field: one "entryId|field|value" per line
// (lines without a "|" are ignored). Log: data/patch/set-entry-field-log.json.
// Runs from .github/workflows/set-entry-field.yml with CONTENTFUL_MANAGEMENT_TOKEN.
import fs from 'node:fs/promises'
const TOKEN = process.env.CONTENTFUL_MANAGEMENT_TOKEN
const base = 'https://api.contentful.com/spaces/yl6xhrcd616q/environments/master'
const L = 'en-US'
async function cma(path, opts = {}) {
  const r = await fetch(base + path, { ...opts, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/vnd.contentful.management.v1+json', ...(opts.headers || {}) } })
  const body = r.status === 204 ? null : await r.json().catch(() => null)
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path}: ${r.status} ${JSON.stringify(body)?.slice(0, 300)}`)
  return body
}
const lines = (await fs.readFile('data/patch/run-set-entry-field', 'utf8')).split('\n').filter(l => l.includes('|'))
const log = []
for (const l of lines) {
  const [id, field, ...rest] = l.split('|')
  const value = rest.join('|').trim()
  try {
    let e = await cma(`/entries/${id.trim()}`)
    // "id|__publish__|" publishes the entry as it stands; the log lists the fields that differ from the published version.
    if (field.trim() === '__publish__') {
      const pub = await fetch(`https://cdn.contentful.com/spaces/yl6xhrcd616q/environments/master/entries/${e.sys.id}?access_token=${process.env.CDA_TOKEN || ''}`).then(r => r.ok ? r.json() : null).catch(() => null)
      const changed = pub ? Object.keys(e.fields).filter(k => JSON.stringify(e.fields[k]?.[L]) !== JSON.stringify(pub.fields?.[k])) : 'unknown'
      await cma(`/entries/${e.sys.id}/published`, { method: 'PUT', headers: { 'X-Contentful-Version': String(e.sys.version) } })
      log.push({ id: e.sys.id, published: true, fieldsDifferingFromLive: changed })
      continue
    }
    const wasPublished = !!e.sys.publishedVersion && e.sys.version === e.sys.publishedVersion + 1
    const before = e.fields[field.trim()]?.[L] ?? null
    // "num:3.92" sets a Number field.
    e.fields[field.trim()] = { [L]: value.startsWith('num:') ? Number(value.slice(4)) : value }
    e = await cma(`/entries/${e.sys.id}`, { method: 'PUT', headers: { 'X-Contentful-Version': String(e.sys.version) }, body: JSON.stringify({ fields: e.fields }) })
    if (wasPublished) await cma(`/entries/${e.sys.id}/published`, { method: 'PUT', headers: { 'X-Contentful-Version': String(e.sys.version) } })
    log.push({ id: id.trim(), field: field.trim(), before, after: value, published: wasPublished })
  } catch (err) { log.push({ id: id.trim(), field: field.trim(), error: String(err) }) }
}
await fs.writeFile('data/patch/set-entry-field-log.json', JSON.stringify(log, null, 1))
console.log(JSON.stringify(log))
