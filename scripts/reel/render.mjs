// Renders a reel: node render.mjs <reel.json> <photo> <flyFramesDir> <voiceDir|-> <outDir> [stills at t...]
// With a voice folder (from scripts/reel-voice.mjs), each scene lasts as long as
// its narration needs, and the clips are mixed in at the scene starts.
import fs from 'node:fs'; import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const [,, cfgPath, photo, flyDir, voiceDir, out, ...only] = process.argv
const R = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
const here = path.dirname(new URL(import.meta.url).pathname)
const FPS = 30
const fly = fs.readdirSync(flyDir).filter(f => f.endsWith('.jpg')).sort()
const FLY = fly.length / FPS
// Scene lengths (seconds). Crossfades sit at the start of each scene. Each
// voice clip starts LEAD seconds into its scene and leaves TAIL after it.
const voice = voiceDir && voiceDir !== '-' ? JSON.parse(fs.readFileSync(path.join(voiceDir, 'index.json'), 'utf8')) : []
const vlen = k => voice.filter(v => v.scene === k).reduce((a, v) => a + v.seconds + 0.35, 0)
const LEAD = { a: 0.7, b: 1.0, c: 0.8, d: 1.0, e: 0.8 }, TAIL = { a: 0.9, b: 0.6, c: 0.7, d: 1.4, e: 1.8 }
const HOLD = 1.6 // seconds the map holds on the pin and its label
// The map line is timed to end just as the pin drops, after the zoom has done its work.
LEAD.b = Math.max(0.8, FLY - 1.0 - vlen('b') + 0.8)
const fit = (k, min) => voice.length ? Math.max(min, LEAD[k] + vlen(k) + TAIL[k]) : min
const len = { a: fit('a', 3.6), b: Math.max(fit('b', 0), FLY + HOLD), c: fit('c', 6.4), d: fit('d', 3.4), e: fit('e', 3.2) }
const S = { a: 0 }; S.b = len.a; S.c = S.b + len.b; S.d = S.c + len.c; S.e = S.d + len.d; S.end = S.e + len.e
const PIN = S.b + FLY - 1.0 // the pin drops as the zoom settles
const chan = R.channelImage && fs.existsSync(path.join(path.dirname(cfgPath), R.channelImage)) ? path.resolve(path.dirname(cfgPath), R.channelImage) : null
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const font = f => 'file://' + path.join(here, 'fonts', f)
const html = `<!doctype html><html><head><style>
@font-face{font-family:DMS;src:url(${font('fontsource-dm-serif-display-5.3.0/files/dm-serif-display-latin-400-normal.woff2')})}
@font-face{font-family:Plex;font-weight:400;src:url(${font('fontsource-ibm-plex-sans-5.3.0/files/ibm-plex-sans-latin-400-normal.woff2')})}
@font-face{font-family:Plex;font-weight:600;src:url(${font('fontsource-ibm-plex-sans-5.3.0/files/ibm-plex-sans-latin-600-normal.woff2')})}
*{box-sizing:border-box;margin:0}
body{width:1080px;height:1920px;overflow:hidden;background:#0d2661;font-family:Plex;color:#fff}
.layer{position:absolute;inset:0;overflow:hidden}
#photo img{position:absolute;height:100%;top:0;left:0;will-change:transform}
#shadeA{background:linear-gradient(to bottom,rgba(8,20,50,.55) 0%,rgba(8,20,50,0) 28%,rgba(8,20,50,0) 45%,rgba(8,20,50,.85) 78%,rgba(8,20,50,.92) 100%)}
#shadeC{background:rgba(8,20,50,.72)}
.logo{position:absolute;top:150px;left:80px;width:120px;height:120px}
.kicker{font-weight:600;font-size:34px;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.8)}
#a .kicker{position:absolute;left:80px;bottom:720px}
#a h1{position:absolute;left:80px;right:80px;bottom:470px;font-family:DMS;font-weight:400;font-size:118px;line-height:1.02}
.credit{position:absolute;left:80px;right:80px;bottom:150px;font-size:22px;color:rgba(255,255,255,.55)}
#map img{position:absolute;inset:0;width:100%;height:100%}
#pin{position:absolute;left:540px;top:960px;width:0;height:0}
#pin .dot{position:absolute;left:-30px;top:-30px;width:60px;height:60px;border-radius:50%;background:#C8412A;border:7px solid #fff;box-shadow:0 6px 22px rgba(0,0,0,.35)}
#pin .ring{position:absolute;left:-30px;top:-30px;width:60px;height:60px;border-radius:50%;border:5px solid #C8412A}
#tag{position:absolute;left:50%;top:1030px;transform:translateX(-50%);background:#fff;color:#0d2661;border-radius:22px;padding:22px 34px;font-size:38px;font-weight:600;white-space:nowrap;box-shadow:0 10px 30px rgba(0,0,0,.25)}
#tag small{display:block;font-size:26px;font-weight:400;color:#4a5a7a;margin-top:4px}
#mapcredit{position:absolute;right:24px;bottom:24px;font-size:20px;color:rgba(0,0,0,.6);background:rgba(255,255,255,.8);padding:4px 10px;border-radius:6px}
#c .body{position:absolute;left:80px;right:80px;top:420px;transform-origin:0 0}
#c p{font-size:54px;line-height:1.38}
#c .kicker{margin-bottom:44px}
#d .card{position:absolute;left:80px;right:80px;top:880px;background:#fff;color:#0d2661;border-radius:36px;padding:64px 60px}
#d .card .kicker{color:#C8412A;font-size:30px}
#d .chan{display:flex;align-items:center;gap:36px;padding-bottom:40px;margin-bottom:8px;border-bottom:2px solid #e3e8f2}
#d .chan img{width:220px;height:220px;border-radius:26px;flex-shrink:0;box-shadow:0 4px 16px rgba(13,38,97,.15)}
#d .show{font-size:46px;font-weight:600;margin-top:12px;line-height:1.15}
#d .pub{font-size:32px;color:#4a5a7a;margin-top:6px}
#d h2{font-family:DMS;font-weight:400;font-size:76px;line-height:1.08;margin:28px 0 30px}
#d .meta{font-size:38px;color:#4a5a7a}
#d .note{position:absolute;left:80px;right:80px;top:1340px;font-size:38px;line-height:1.4;color:rgba(255,255,255,.85)}
#e{background:#153B8F;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 90px 140px}
#e img{width:260px;height:260px;margin-bottom:70px}
#e p{font-size:46px;line-height:1.35;color:rgba(255,255,255,.88)}
#e .url{font-family:DMS;font-size:70px;margin-top:36px;color:#fff}
</style></head><body>
<div class="layer" id="photo"><img src="file://${photo}"></div>
<div class="layer" id="shadeA"></div><div class="layer" id="shadeC"></div>
<div class="layer" id="a"><img class="logo" src="file://${here}/logo.png"><div class="kicker">${esc(R.city)}${R.year ? ' · ' + esc(R.year) : ''}</div><h1>${esc(R.title)}</h1><div class="credit">${esc(R.photoCredit)}</div></div>
<div class="layer" id="map"><img id="mapimg"><div id="pin"><div class="ring"></div><div class="dot"></div></div><div id="tag">${esc(R.place)}<small>${esc(R.city)}</small></div><div id="mapcredit">© Mapbox © OpenStreetMap</div></div>
<div class="layer" id="c"><div class="body"><div class="kicker">${esc(R.title)}</div><p>${esc(R.description)}</p></div><div class="credit">${esc(R.photoCredit)}</div></div>
<div class="layer" id="d"><div class="card">${chan ? `<div class="chan"><img src="file://${chan}"><div><div class="kicker">${esc(R.kind)}</div><div class="show">${esc(R.show)}</div>${R.publisher ? `<div class="pub">${esc(R.publisher)}</div>` : ''}</div></div>` : `<div class="kicker">${esc(R.kind)}</div>`}<h2>${esc(R.episode)}</h2><div class="meta">${chan ? '' : esc(R.show) + ' · '}${R.minutes} min</div></div></div>
<div class="layer" id="e"><img src="file://${here}/logo.png"><p>The guidebook companion for curious travelers in Europe</p><div class="url">${esc(R.url)}</div></div>
<script>
const S=${JSON.stringify(S)}, PIN=${PIN}, FLYN=${fly.length}, FLYDIR=${JSON.stringify(flyDir)}, FLYF=${JSON.stringify(fly)};
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), io=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2, out=t=>1-Math.pow(1-t,3);
const $=id=>document.getElementById(id);
const back=t=>{const x=1-t;return 1-(x*x*(2.6*x-1.6))};
window.setT=async t=>{
  const img=$('photo').querySelector('img'), W=img.naturalWidth*1920/img.naturalHeight;
  // Photo: slow pan across the facade in A; held, darker, in C.
  const pa=cl(t/S.c), px=-(W-1080)*(0.25+0.35*pa), sc=1.04+0.04*pa;
  img.style.transform='translate('+px+'px,0) scale('+sc+')'; img.style.transformOrigin='50% 50%';
  const inA=t<S.c, fadeA=cl((t-0.15)/0.7);
  $('a').style.opacity=t<S.b?1:1-cl((t-S.b)/0.5);
  $('a').querySelector('h1').style.transform='translateY('+(40*(1-out(cl((t-0.35)/0.8))))+'px)';
  $('a').querySelector('h1').style.opacity=out(cl((t-0.35)/0.8));
  $('a').querySelector('.kicker').style.opacity=out(cl((t-0.15)/0.7));
  $('shadeA').style.opacity=t<S.c?1:0;
  // Map
  const mIn=cl((t-S.b)/0.5), mOut=1-cl((t-S.c)/0.5);
  $('map').style.opacity=t<S.b?0:(t<S.c?mIn:mOut);
  const fi=Math.round(cl((t-S.b)*30,0,FLYN-1)); const src='file://'+FLYDIR+'/'+FLYF[fi];
  if($('mapimg').getAttribute('src')!==src){$('mapimg').src=src; await $('mapimg').decode().catch(()=>{});}
  const pinT=cl((t-PIN)/0.45);
  $('pin').style.transform='translateY('+(-120*(1-back(pinT)))+'px)'; $('pin').style.opacity=pinT>0?1:0;
  const rT=cl((t-PIN-0.45)/0.9); $('pin').querySelector('.ring').style.transform='scale('+(1+2.2*rT)+')'; $('pin').querySelector('.ring').style.opacity=rT>0?1-rT:0;
  const tagT=out(cl((t-PIN-0.4)/0.5)); $('tag').style.opacity=tagT; $('tag').style.transform='translateX(-50%) translateY('+(20*(1-tagT))+'px)';
  // C: description
  $('shadeC').style.opacity=t<S.c?0:1;
  // The description slides up and shrinks to make room for the media card.
  const cT=out(cl((t-S.c-0.3)/0.8)), u=io(cl((t-S.d)/0.9));
  const fadeE=1-cl((t-S.e)/0.5);
  $('c').style.opacity=t<S.c?0:cT*fadeE;
  $('c').querySelector('.body').style.transform='translateY('+(30*(1-cT)-u*240)+'px) scale('+(1-0.16*u)+')';
  // D: media card
  $('d').style.opacity=t<S.d?0:fadeE;
  const cardT=out(cl((t-S.d-0.3)/0.8)); $('d').querySelector('.card').style.transform='translateY('+(500*(1-cardT))+'px)'; $('d').querySelector('.card').style.opacity=cl(cardT*2);
  // E: end card
  $('e').style.opacity=t<S.e?0:cl((t-S.e)/0.5);
};
</script></body></html>`
const page_html = path.join(out, 'reel.html')
fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(page_html, html)
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 })
await page.goto('file://' + page_html)
await page.evaluate(() => document.fonts.ready)
await page.waitForFunction(() => [...document.images].every(i => i.complete || !i.src))
const shot = async (t, file) => { await page.evaluate(t => window.setT(t), t); await page.screenshot({ path: file, type: 'jpeg', quality: 92 }) }
if (only.length) { for (const t of only) await shot(+t, path.join(out, `still-${t}.jpg`)); await browser.close(); process.exit(0) }
const total = Math.round(S.end * FPS)
const fdir = path.join(out, 'frames'); fs.mkdirSync(fdir, { recursive: true })
for (let i = 0; i < total; i++) await shot(i / FPS, path.join(fdir, String(i).padStart(4, '0') + '.jpg'))
await browser.close()
// One file per scene, then concat.
const cuts = [S.a, S.b, S.c, S.d, S.e, S.end].map(s => Math.round(s * FPS))
const list = []
for (let k = 0; k < 5; k++) {
  const tmp = path.join(out, `scene${k}.tmp.mp4`), fin = path.join(out, `scene${k}.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-start_number', String(cuts[k]), '-i', path.join(fdir, '%04d.jpg'),
    '-frames:v', String(cuts[k + 1] - cuts[k]), '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30', tmp])
  fs.renameSync(tmp, fin); list.push(`file '${fin}'`)
}
fs.writeFileSync(path.join(out, 'list.txt'), list.join('\n'))
const silent = path.join(out, `${R.slug}-silent.mp4`)
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(out, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', silent])
if (voice.length) {
  // Each clip is delayed to its place in the timeline; lines in one scene follow each other.
  const ins = [], f = []; let at = {}
  voice.forEach((v, i) => {
    const t0 = at[v.scene] ?? S[v.scene] + LEAD[v.scene]; at[v.scene] = t0 + v.seconds + 0.35
    ins.push('-i', path.join(voiceDir, `${v.n}.mp3`)); const ms = Math.round(t0 * 1000)
    f.push(`[${i + 1}:a]aresample=48000,adelay=${ms}|${ms}[v${i}]`)
  })
  f.push(`${voice.map((_, i) => `[v${i}]`).join('')}amix=inputs=${voice.length}:normalize=0,apad,atrim=end=${S.end.toFixed(3)}[a]`)
  const tmp = path.join(out, `${R.slug}.tmp.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, ...ins, '-filter_complex', f.join(';'), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart', tmp])
  fs.renameSync(tmp, path.join(out, `${R.slug}.mp4`))
} else fs.renameSync(silent, path.join(out, `${R.slug}.mp4`))
console.log('done', total, 'frames', S)
