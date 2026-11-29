// Sets a text field on city entries and republishes them if they were published.
// data/run-set-city-field: one "City name|field|value" per line (lines without
// a "|" are ignored). Log: data/set-city-field-log.json.
// Runs from .github/workflows/set-city-field.yml with CONTENTFUL_MANAGEMENT_TOKEN.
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
const lines = (await fs.readFile('data/run-set-city-field', 'utf8')).split('\n').filter(l => l.includes('|'))
const log = []
for (const l of lines) {
  const [city, field, value] = l.split('|').map(s => s.trim())
  try {
    const found = (await cma(`/entries?content_type=city&fields.cityName=${encodeURIComponent(city)}&limit=5`)).items
    if (found.length !== 1) throw new Error(`${found.length} city entries named ${city}`)
    let e = found[0]
    const wasPublished = !!e.sys.publishedVersion && e.sys.version === e.sys.publishedVersion + 1
    const before = e.fields[field]?.[L] ?? null
    e.fields[field] = { [L]: value }
    e = await cma(`/entries/${e.sys.id}`, { method: 'PUT', headers: { 'X-Contentful-Version': String(e.sys.version) }, body: JSON.stringify({ fields: e.fields }) })
    if (wasPublished) await cma(`/entries/${e.sys.id}/published`, { method: 'PUT', headers: { 'X-Contentful-Version': String(e.sys.version) } })
    log.push({ city, field, before, after: value, published: wasPublished })
  } catch (err) { log.push({ city, field, error: String(err) }) }
}
await fs.writeFile('data/set-city-field-log.json', JSON.stringify(log, null, 1))
console.log(JSON.stringify(log))
