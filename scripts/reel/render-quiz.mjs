// Renders a quiz-style reel: node render-quiz.mjs <reel.json> <photo> <flyFramesDir> <voiceDir|-> <outDir> [stills at t...]
// A question with three options and a countdown, the reveal, the map, the
// explanation, the media card, and the end card. Scene lengths follow the
// narration (scripts/reel-voice.mjs), and the Threads chime opens and closes it.
import fs from 'node:fs'; import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright')
const [,, cfgPath, photo, flyDir, voiceDir, out, ...only] = process.argv
const R = JSON.parse(fs.readFileSync(cfgPath, 'utf8'))
const here = path.dirname(new URL(import.meta.url).pathname)
const FPS = 30
const fly = fs.readdirSync(flyDir).filter(f => f.endsWith('.jpg')).sort()
const FLY_SPEED = 1.3 // the map flyover plays this much faster than it was recorded
const FLY = fly.length / FPS / FLY_SPEED
// With no voice folder ("-"), the lines in the config set the pace at a reading
// speed, and only the chime is heard.
const SILENT = voiceDir === '-'
const voice = SILENT
  ? R.voice.map((v, n) => ({ n, scene: v.scene, seconds: v.text.split(/\s+/).length / 2.6 + 0.4 }))
  : JSON.parse(fs.readFileSync(path.join(voiceDir, 'index.json'), 'utf8'))
const dur = k => voice.filter(v => v.scene === k).reduce((a, v) => a + v.seconds, 0)
const CHIME_FILE = path.join(here, '..', '..', 'public', 'audio', 'chime.mp3'), CHIME = 3.03, CHIME_LEAD = 2.0
const COUNT = 4.0 // seconds of countdown before the answer
const HOLD = 0.7 // extra seconds the map holds on the pin and its label
// When each narration line starts, by scene, and the scene boundaries.
const start = { q: CHIME_LEAD }
start.q2 = start.q + dur('q') + 0.5
const S = { q: 0 }
S.count = start.q2 + dur('q2') + 0.4
S.r = S.count + COUNT
start.r = S.r + 0.6
S.b = start.r + dur('r') + 0.9
start.b = S.b + Math.max(0.8, FLY - 1.0 - dur('b') + 0.4) // ends as the pin drops
S.c = Math.max(S.b + FLY + HOLD, start.b + dur('b') + 0.6)
start.c = S.c + 0.8
S.d = start.c + dur('c') + 0.7
start.d = S.d + 1.0
S.e = start.d + dur('d') + 1.2
start.e = S.e + 0.8
const CHIME_OUT = start.e + dur('e') + 0.4
S.end = CHIME_OUT + CHIME
const OPT = [0, 1, 2].map(i => start.q2 + i * dur('q2') / 3) // each option appears as it is read
const PIN = S.b + FLY - 1.0 // the pin drops as the zoom settles
const TAG = S.b + 0.4 // the place label is up for most of the zoom, so it can be read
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
#shadeQ{background:rgba(8,20,50,.84)}
#q .label{position:absolute;left:228px;top:190px;font-weight:600;font-size:30px;letter-spacing:.16em;text-transform:uppercase}
#q .logo{width:200px;height:200px;top:170px}
#q .kicker{position:absolute;left:80px;top:470px}
#q h1{position:absolute;left:80px;right:80px;top:540px;font-family:DMS;font-weight:400;font-size:96px;line-height:1.05}
#q .opts{position:absolute;left:80px;right:80px;top:950px;display:flex;flex-direction:column;gap:30px}
.opt{position:relative;display:flex;align-items:center;gap:34px;padding:30px 36px;border-radius:30px;background:rgba(255,255,255,.1);border:2px solid rgba(255,255,255,.25);font-size:50px;font-weight:600;overflow:hidden}
.opt .fill{position:absolute;inset:0;background:#fff;opacity:0}
.opt b,.opt span{position:relative}
.opt b{flex:none;width:76px;height:76px;border-radius:50%;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;font-size:40px}
.opt small{display:block;font-size:34px;font-weight:400;height:0;overflow:hidden;opacity:0}
#timer{position:absolute;left:80px;right:80px;top:1500px;height:14px;border-radius:7px;background:rgba(255,255,255,.18);overflow:hidden}
#timer i{display:block;height:100%;background:#fff;transform-origin:0 50%}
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
#d .card{position:absolute;left:80px;right:80px;bottom:220px;background:#fff;color:#0d2661;border-radius:36px;padding:64px 60px}
#d .card .kicker{color:#C8412A;font-size:30px}
#d .chan{display:flex;align-items:center;gap:36px;padding-bottom:40px;margin-bottom:8px;border-bottom:2px solid #e3e8f2}
#d .chan img{width:220px;height:220px;border-radius:26px;flex-shrink:0;box-shadow:0 4px 16px rgba(13,38,97,.15)}
#d .show{font-size:46px;font-weight:600;margin-top:12px;line-height:1.15}
#d .pub{font-size:32px;color:#4a5a7a;margin-top:6px}
#d h2{font-family:DMS;font-weight:400;font-size:76px;line-height:1.08;margin:28px 0 30px}
#d .meta{font-size:38px;color:#4a5a7a}
#d .note{position:absolute;left:80px;right:80px;top:1340px;font-size:38px;line-height:1.4;color:rgba(255,255,255,.85)}
#e{background:linear-gradient(rgba(24,36,64,.78),rgba(24,36,64,.78)),url(file://${here}/end-bg.jpg) center/cover;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:0 90px 140px}
#e img{width:260px;height:260px;margin-bottom:70px}
#e p{font-size:46px;line-height:1.35;color:rgba(255,255,255,.88)}
#e .url{font-family:DMS;font-size:70px;margin-top:36px;color:#fff}
</style></head><body>
<div class="layer" id="photo"><img src="file://${photo}"></div>
<div class="layer" id="shadeQ"></div><div class="layer" id="shadeC"></div>
<div class="layer" id="q"><img class="logo" src="file://${here}/logo.png"><div class="kicker">${esc(R.city)}${R.year ? ' · ' + esc(R.year) : ''}</div><h1>${esc(R.question)}</h1>
<div class="opts">${R.options.map((o, i) => `<div class="opt" id="opt${i}"><div class="fill"></div><b>${'ABC'[i]}</b><span>${esc(o)}${i === R.answer && R.answerName ? `<small>${esc(R.answerName)}</small>` : ''}</span></div>`).join('')}</div>
<div id="timer"><i></i></div><div class="credit">${esc(R.photoCredit)}</div></div>
<div class="layer" id="map"><img id="mapimg"><div id="pin"><div class="ring"></div><div class="dot"></div></div><div id="tag">${esc(R.place)}<small>${esc(R.city)}</small></div><div id="mapcredit">© Mapbox © OpenStreetMap</div></div>
<div class="layer" id="c"><div class="body"><div class="kicker">${esc(R.title)}</div><p>${esc(R.explanation)}</p></div><div class="credit">${esc(R.photoCredit)}</div></div>
<div class="layer" id="d"><div class="card">${chan ? `<div class="chan"><img src="file://${chan}"><div><div class="kicker">${esc(R.kind)}</div><div class="show">${esc(R.show)}</div>${R.publisher ? `<div class="pub">${esc(R.publisher)}</div>` : ''}</div></div>` : `<div class="kicker">${esc(R.kind)}</div>`}<h2>${esc(R.episode)}</h2><div class="meta">${chan ? '' : esc(R.show) + ' · '}${R.minutes} min</div></div></div>
<div class="layer" id="e"><img src="file://${here}/logo.png"><p>The guidebook companion for curious travelers in Europe</p><div class="url">${esc(R.url)}</div></div>
<script>
const S=${JSON.stringify(S)}, PIN=${PIN}, TAG=${TAG}, OPT=${JSON.stringify(OPT)}, ANS=${R.answer}, START=${JSON.stringify(start)}, FLYN=${fly.length}, FLYS=${FLY_SPEED}, FLYDIR=${JSON.stringify(flyDir)}, FLYF=${JSON.stringify(fly)};
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)), io=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2, out=t=>1-Math.pow(1-t,3);
const $=id=>document.getElementById(id);
const back=t=>{const x=1-t;return 1-(x*x*(2.6*x-1.6))};
window.setT=async t=>{
  const img=$('photo').querySelector('img'), W=img.naturalWidth*1920/img.naturalHeight;
  // Photo: slow pan across the facade in A; held, darker, in C.
  const pa=cl(t/S.c), px=-(W-1080)*(0.25+0.35*pa), sc=1.04+0.04*pa;
  img.style.transform='translate('+px+'px,0) scale('+sc+')'; img.style.transformOrigin='50% 50%';
  // Q: question, options as they are read, countdown, then the reveal.
  $('q').style.opacity=t<S.b?1:1-cl((t-S.b)/0.5);
  $('shadeQ').style.opacity=t<S.c?1:0;
  const hT=out(cl((t-0.5)/0.8)); $('q').querySelector('h1').style.opacity=hT; $('q').querySelector('h1').style.transform='translateY('+(40*(1-hT))+'px)';
  $('q').querySelector('.kicker').style.opacity=out(cl((t-0.3)/0.7));
  const rv=cl((t-S.r)/0.45);
  for(let i=0;i<3;i++){
    const o=$('opt'+i), aT=out(cl((t-OPT[i])/0.5));
    const right=i===ANS;
    o.style.opacity=aT*(right?1:1-0.65*rv); o.style.transform='translateX('+(-60*(1-aT))+'px)';
    o.querySelector('.fill').style.opacity=right?rv:0;
    o.style.color=right&&rv>0.5?'#0d2661':'#fff';
    o.querySelector('b').style.background=right&&rv>0.5?'#C8412A':'rgba(255,255,255,.18)';
    o.querySelector('b').style.color='#fff';
    const sm=o.querySelector('small'); if(sm){ const k=out(cl((t-START.r-1.2)/0.6)); sm.style.opacity=k; sm.style.height=(48*k)+'px' }
  }
  const tm=$('timer'); tm.style.opacity=t<S.count-0.3?0:(t<S.r?cl((t-S.count+0.3)/0.3):1-cl((t-S.r)/0.3));
  tm.querySelector('i').style.transform='scaleX('+(1-cl((t-S.count)/(S.r-S.count)))+')';
  // Map
  const mIn=cl((t-S.b)/0.5), mOut=1-cl((t-S.c)/0.5);
  $('map').style.opacity=t<S.b?0:(t<S.c?mIn:mOut);
  const fi=Math.round(cl((t-S.b)*30*FLYS,0,FLYN-1)); const src='file://'+FLYDIR+'/'+FLYF[fi];
  if($('mapimg').getAttribute('src')!==src){$('mapimg').src=src; await $('mapimg').decode().catch(()=>{});}
  const pinT=cl((t-PIN)/0.45);
  $('pin').style.transform='translateY('+(-120*(1-back(pinT)))+'px)'; $('pin').style.opacity=pinT>0?1:0;
  const rT=cl((t-PIN-0.45)/0.9); $('pin').querySelector('.ring').style.transform='scale('+(1+2.2*rT)+')'; $('pin').querySelector('.ring').style.opacity=rT>0?1-rT:0;
  const tagT=out(cl((t-TAG)/0.5)); $('tag').style.opacity=tagT; $('tag').style.transform='translateX(-50%) translateY('+(20*(1-tagT))+'px)';
  // C: description
  $('shadeC').style.opacity=t<S.c?0:1;
  // The description slides up and shrinks to make room for the media card.
  const cT=out(cl((t-S.c-0.3)/0.8)), u=io(cl((t-S.d)/0.9));
  const fadeE=1-cl((t-S.e)/0.5);
  $('c').style.opacity=t<S.c?0:cT*fadeE;
  // Shrink just enough that the paragraph clears the card with room to spare.
  const body=$('c').querySelector('.body'), card=$('d').querySelector('.card');
  const fitS=Math.min(0.84,(card.offsetTop-70-170)/body.offsetHeight);
  body.style.transform='translateY('+(30*(1-cT)-u*(body.offsetTop-170))+'px) scale('+(1-(1-fitS)*u)+')';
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
const cuts = [S.q, S.r, S.b, S.c, S.d, S.e, S.end].map(s => Math.round(s * FPS))
const list = []
for (let k = 0; k < cuts.length - 1; k++) {
  const tmp = path.join(out, `scene${k}.tmp.mp4`), fin = path.join(out, `scene${k}.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-start_number', String(cuts[k]), '-i', path.join(fdir, '%04d.jpg'),
    '-frames:v', String(cuts[k + 1] - cuts[k]), '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30', tmp])
  fs.renameSync(tmp, fin); list.push(`file '${fin}'`)
}
fs.writeFileSync(path.join(out, 'list.txt'), list.join('\n'))
const silent = path.join(out, `${R.slug}-silent.mp4`)
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(out, 'list.txt'), '-c', 'copy', '-movflags', '+faststart', silent])
{
  // Each line at its start time, plus the chime at the open and the close.
  const ins = [], f = [], spoken = SILENT ? [] : voice
  spoken.forEach((v, i) => {
    ins.push('-i', path.join(voiceDir, `${v.n}.mp3`)); const ms = Math.round(start[v.scene] * 1000)
    f.push(`[${i + 1}:a]aresample=48000,adelay=${ms}|${ms}[v${i}]`)
  })
  const n = spoken.length
  ins.push('-i', CHIME_FILE, '-i', CHIME_FILE)
  f.push(`[${n + 1}:a]aresample=48000,volume=0.8[c0]`)
  const co = Math.round(CHIME_OUT * 1000); f.push(`[${n + 2}:a]aresample=48000,volume=0.8,adelay=${co}|${co}[c1]`)
  f.push(`${spoken.map((_, i) => `[v${i}]`).join('')}[c0][c1]amix=inputs=${n + 2}:normalize=0,apad,atrim=end=${S.end.toFixed(3)}[a]`)
  const tmp = path.join(out, `${R.slug}.tmp.mp4`)
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, ...ins, '-filter_complex', f.join(';'), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-movflags', '+faststart', tmp])
  fs.renameSync(tmp, path.join(out, `${R.slug}.mp4`))
}
console.log('done', total, 'frames', S)
