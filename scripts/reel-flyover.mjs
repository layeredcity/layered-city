// Map fly-in clip for social reels: Mapbox GL (the app's style) in headless
// Chromium, zooming from the city down to a story’s pin, one screenshot per frame.
// data/reels/run: one "slug|lon|lat" per line. Writes data/reels/<slug>-fly.mp4
// (1080x1920, 30 fps, no pin: the pin stays at the center and is drawn later).
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const T = process.env.VITE_MAPBOX_TOKEN
const FPS = 30, HOLD_A = 0.5, FLY = 4.6, HOLD_B = 0.6
const Z0 = 11.2, Z1 = 15.6
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

const html = `<!doctype html><html><head>
<link href="https://api.mapbox.com/mapbox-gl-js/v3.4.0/mapbox-gl.css" rel="stylesheet">
<script src="https://api.mapbox.com/mapbox-gl-js/v3.4.0/mapbox-gl.js"></script>
<style>html,body,#m{margin:0;width:100%;height:100%}</style></head>
<body><div id="m"></div></body></html>`

const lines = fs.readFileSync('data/reels/run', 'utf8').split('\n').filter(l => l.includes('|'))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] })
for (const l of lines) {
  const [slug, lon, lat] = l.split('|').map(s => s.trim())
  const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2 })
  await page.route('https://reel.local/', r => r.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('https://reel.local/')
  await page.evaluate(async ([T, lon, lat, z]) => {
    mapboxgl.accessToken = T
    window.map = new mapboxgl.Map({ container: 'm', style: 'mapbox://styles/mapbox/streets-v12',
      center: [lon, lat], zoom: z, interactive: false, attributionControl: false,
      projection: 'mercator', fadeDuration: 0, preserveDrawingBuffer: true })
    document.querySelector('.mapboxgl-ctrl-logo')?.remove()
    await new Promise(r => map.once('idle', r))
  }, [T, +lon, +lat, Z0])
  const dir = `/tmp/fly-${slug}`; fs.mkdirSync(dir, { recursive: true })
  const total = Math.round((HOLD_A + FLY + HOLD_B) * FPS)
  for (let i = 0; i < total; i++) {
    const t = Math.min(1, Math.max(0, (i / FPS - HOLD_A) / FLY))
    const zoom = Z0 + (Z1 - Z0) * ease(t)
    await page.evaluate(async z => {
      map.jumpTo({ zoom: z })
      if (!map.loaded() || !map.areTilesLoaded()) await new Promise(r => map.once('idle', r))
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
    }, zoom)
    await page.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 92 })
  }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', `${dir}/%04d.jpg`,
    '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', `data/reels/${slug}-fly.mp4`])
  console.log(`::notice::${slug}-fly.mp4 (${total} frames)`)
  await page.close()
}
await browser.close()
