import fs from 'node:fs'
import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// After the build, write static pages for link previews and search engines
// (scripts/prerender.mjs). A failure there never fails the build.
const prerender = {
  name: 'layered-city-prerender',
  apply: 'build',
  async closeBundle() {
    try { await (await import('./scripts/prerender.mjs')).default() }
    catch (e) { console.warn('[prerender] skipped:', e.message) }
  },
}

// The length in minutes of each narrated thread, read from
// public/audio/<slug>/index.json when the site is built. The city page shows it
// on the history's Listen button without fetching anything first.
const audioMinutes = {
  name: 'layered-city-audio-minutes',
  resolveId: id => (id === 'virtual:audio-minutes' ? '\0audio-minutes' : null),
  load(id) {
    if (id !== '\0audio-minutes') return null
    const dir = path.resolve('public/audio')
    const out = {}
    for (const slug of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(dir, slug, 'index.json'), 'utf8'))
        const secs = (d.segments || []).reduce((s, x) => s + (x.dur || 0), 0)
        if (secs) out[slug] = Math.max(1, Math.round(secs / 60))
      } catch { /* not narrated */ }
    }
    return 'export default ' + JSON.stringify(out)
  },
}

export default defineConfig({
  plugins: [react(), prerender, audioMinutes],
})
