// Tangents: a separate small app built from the same threads, photos, and
// narration as Layered City. It is served at /tangents/ on the same site, so
// the photos (/threads/), covers (/covers/), audio (/audio/), and story
// snapshot (/content/) are shared with the main app.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  root: path.resolve('tangents'),
  base: '/tangents/',
  envDir: path.resolve('.'),
  plugins: [react()],
  build: { outDir: path.resolve('dist/tangents'), emptyOutDir: true },
  server: { fs: { allow: [path.resolve('.')] } },
})
