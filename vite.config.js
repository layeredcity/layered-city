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

// Touch screens keep :hover on whatever was last touched, so a row stayed in
// its hover state after a swipe. Every :hover rule is wrapped in
// @media (hover: hover), for mice and trackpads, and copied with :hover
// changed to .is-pressed, which src/utils/pressed.js adds while a finger is
// down on an element and removes when it lifts or starts to scroll.
const touchHover = {
  postcssPlugin: 'layered-city-touch-hover',
  Once(root, { AtRule }) {
    root.walkRules(rule => {
      if (!rule.selector.includes(':hover')) return
      if (rule.parent?.type === 'atrule' && /keyframes/.test(rule.parent.name)) return
      if (rule.parent?.type === 'atrule' && rule.parent.params.includes('hover: hover')) return
      const pressed = rule.clone({ selector: rule.selector.replace(/:hover/g, '.is-pressed') })
      const media = new AtRule({ name: 'media', params: '(hover: hover)' })
      rule.before(media)
      media.append(rule.clone())
      rule.replaceWith(pressed)
    })
  },
}

// The About tab's text, also written as /about.json so the iOS app can load
// the current version from the website instead of waiting for an app update.
const aboutJson = {
  name: 'layered-city-about-json',
  apply: 'build',
  async generateBundle() {
    const mod = await import(path.resolve('src/data/about.js') + '?t=' + Date.now())
    this.emitFile({ type: 'asset', fileName: 'about.json', source: JSON.stringify({ sections: mod.default }) })
  },
}

export default defineConfig({
  plugins: [react(), prerender, audioMinutes, aboutJson],
  css: { postcss: { plugins: [touchHover] } },
})
