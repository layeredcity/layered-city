// App Store Connect helper for the iOS build workflow. Reads the API key from
// ASC_KEY_ID, ASC_ISSUER_ID, and ASC_KEY_P8 (never written to the repo).
// Makes sure the app's bundle ID is registered, checks that an app record
// exists for it, and prints the team ID that Xcode signs with.
import { createPrivateKey, sign } from 'node:crypto'
import { readFileSync, appendFileSync } from 'node:fs'

const { ASC_KEY_ID: kid, ASC_ISSUER_ID: iss, ASC_KEY_P8: p8 } = process.env
if (!kid || !iss || !p8) { console.error('Missing ASC_KEY_ID, ASC_ISSUER_ID, or ASC_KEY_P8 secret.'); process.exit(1) }
const bundleId = JSON.parse(readFileSync('capacitor.config.json', 'utf8')).appId
const appName = JSON.parse(readFileSync('capacitor.config.json', 'utf8')).appName

const b64 = b => Buffer.from(b).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const head = b64(JSON.stringify({ alg: 'ES256', kid, typ: 'JWT' }))
const body = b64(JSON.stringify({ iss, iat: now, exp: now + 15 * 60, aud: 'appstoreconnect-v1' }))
const sig = sign('sha256', Buffer.from(head + '.' + body), { key: createPrivateKey(p8), dsaEncoding: 'ieee-p1363' })
const jwt = `${head}.${body}.${b64(sig)}`

const api = async (path, opts = {}) => {
  const r = await fetch('https://api.appstoreconnect.apple.com' + path, { ...opts, headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' } })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${r.status} ${path}: ${JSON.stringify(j.errors || j)}`)
  return j
}

let bid = (await api(`/v1/bundleIds?filter[identifier]=${encodeURIComponent(bundleId)}&filter[platform]=IOS`)).data.find(d => d.attributes.identifier === bundleId)
if (!bid) {
  console.log(`Registering bundle ID ${bundleId}`)
  bid = (await api('/v1/bundleIds', { method: 'POST', body: JSON.stringify({ data: { type: 'bundleIds', attributes: { identifier: bundleId, name: appName, platform: 'IOS' } } }) })).data
}
const team = bid.attributes.seedId
console.log(`Bundle ID ${bundleId}, team ${team}`)

const apps = (await api(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}`)).data
if (!apps.length) {
  console.error(`No App Store Connect app uses ${bundleId} yet. Create one in App Store Connect (Apps › + › New App) with this bundle ID, then run the build again.`)
  process.exit(1)
}
const latest = (await api(`/v1/apps/${apps[0].id}/appStoreVersions?limit=1`)).data[0]
console.log(`App record: ${apps[0].attributes.name}${latest ? `, latest App Store version ${latest.attributes.versionString}` : ''}`)

if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `team=${team}\n`)
