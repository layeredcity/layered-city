// Builds the copy of the site that ships inside the iOS app (dist-native/).
// Same code as the website, with VITE_NATIVE=1 so the big media folders load
// from layeredcity.com (see src/utils/remote.js). Only the small public files
// are copied in: content snapshot, Words and food audio, food and city photos.
import { build } from 'vite'
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'

const OUT = 'dist-native'
const REMOTE_ONLY = new Set(['audio', 'threads', 'landmarks', 'covers', 'tangents'])

process.env.VITE_NATIVE = '1'
rmSync(OUT, { recursive: true, force: true })
await build({ build: { outDir: OUT, copyPublicDir: false, emptyOutDir: true } })

for (const name of readdirSync('public')) {
  if (REMOTE_ONLY.has(name) || name.startsWith('_')) continue
  cpSync(path.join('public', name), path.join(OUT, name), { recursive: true })
}
const size = dir => readdirSync(dir).reduce((n, f) => {
  const p = path.join(dir, f), s = statSync(p)
  return n + (s.isDirectory() ? size(p) : s.size)
}, 0)
if (!existsSync(path.join(OUT, 'index.html'))) throw new Error('No index.html in ' + OUT)
console.log(`${OUT}: ${(size(OUT) / 1e6).toFixed(1)} MB`)
