// Narration for social reels, in the two Threads voices (data/thread-audio.json):
// `titleVoice` (male) for lines marked "m", `voice` (female) for lines marked "f".
// For each data/reels/<slug>.json named in data/reels/voice-run, records every
// entry of its `voice` array to data/reels/<slug>-voice/<n>.mp3 and writes
// data/reels/<slug>-voice/index.json with each clip's length. Lines whose text
// and voice haven't changed are skipped. A reel may set "speed": { "m": 1.2, "f": 1.1 }
// for faster delivery per voice. eleven_v3 ignores the API's speed setting, so the
// clip is sped up afterwards with ffmpeg's atempo, which keeps the pitch. Needs ELEVENLABS_API_KEY.
import fs from 'node:fs/promises'
import crypto from 'node:crypto'
import { execFile } from 'node:child_process'

const KEY = process.env.ELEVENLABS_API_KEY
if (!KEY) { console.log('::error::ELEVENLABS_API_KEY is not set'); process.exit(1) }
const cfg = JSON.parse(await fs.readFile('data/thread-audio.json', 'utf8'))
const model = cfg.model || 'eleven_v3'
const VOICE = { m: cfg.titleVoice, f: cfg.voice }
const idOf = v => (typeof v === 'string' ? v : v?.voice_id)
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, ['-nostdin', '-loglevel', 'error', ...args], { timeout: 120000 }, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)))
const el = (p, init = {}) => fetch('https://api.elevenlabs.io' + p, { ...init, headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' } })

const mine = new Set(((await (await el('/v1/voices')).json()).voices || []).map(v => v.voice_id))
const live = {}, added = []
async function useVoice(v) {
  const id = idOf(v)
  if (live[id]) return live[id]
  if (mine.has(id) || typeof v === 'string') return (live[id] = id)
  const r = await el(`/v1/voices/add/${v.owner}/${id}`, { method: 'POST', body: JSON.stringify({ new_name: `LC reels – ${v.name || id}`.slice(0, 100) }) })
  if (!r.ok) throw new Error(`Could not add voice ${v.name}: ${r.status} ${(await r.text()).slice(0, 300)}`)
  live[id] = (await r.json()).voice_id || id; added.push(live[id]); return live[id]
}
const pcm = f => new Promise((res, rej) => execFile('ffmpeg', ['-nostdin', '-loglevel', 'error', '-i', f, '-f', 's16le', '-ac', '1', '-ar', '16000', '-'], { encoding: 'buffer', maxBuffer: 1 << 28 }, (e, so) => e ? rej(e) : res(new Int16Array(so.buffer, so.byteOffset, so.length >> 1))))
const dur = async f => Number((await new Promise((res, rej) => execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], (e, so) => e ? rej(e) : res(so)))).trim())

try {
  const slugs = (await fs.readFile('data/reels/voice-run', 'utf8')).split('\n').map(s => s.trim()).filter(Boolean)
  for (const slug of slugs) {
    const reel = JSON.parse(await fs.readFile(`data/reels/${slug}.json`, 'utf8'))
    const dir = `data/reels/${slug}-voice`; await fs.mkdir(dir, { recursive: true })
    const old = JSON.parse(await fs.readFile(`${dir}/index.json`, 'utf8').catch(() => '[]'))
    const index = []
    for (const [n, line] of reel.voice.entries()) {
      const speed = reel.speed?.[line.who]
      const hash = crypto.createHash('sha1').update(`${model}|${idOf(VOICE[line.who])}|${line.text}${speed ? `|${speed}` : ''}`).digest('hex').slice(0, 12)
      const f = `${dir}/${n}.mp3`
      if (old[n]?.hash === hash) { index.push(old[n]); continue }
      const res = await el(`/v1/text-to-speech/${await useVoice(VOICE[line.who])}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', body: JSON.stringify({ text: line.text, model_id: model, voice_settings: { stability: 0.5 } }) })
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
      const d = await res.json()
      const raw = `${dir}/${n}-raw.mp3`; await fs.writeFile(raw, Buffer.from(d.audio_base64, 'base64'))
      // Cut where the last word ends (v3 tends to add a breath), as Threads does.
      const t = line.text; let k = t.length - 1; while (k > 0 && !/[\p{L}\p{N}]/u.test(t[k])) k--
      const a = d.alignment, wordEnd = a.character_start_times_seconds[k + 1] ?? a.character_end_times_seconds[k]
      const s = await pcm(raw), FR = 160
      const loud = i => { let sum = 0; for (let j = i * FR; j < (i + 1) * FR; j++) sum += (s[j] / 32768) ** 2; return 10 * Math.log10(sum / FR + 1e-12) > -40 }
      let i = Math.min(Math.floor((wordEnd + 0.12) * 100), Math.floor(s.length / FR) - 1); while (i > 0 && !loud(i)) i--
      const lastLoud = (i + 1) / 100, end = lastLoud > wordEnd - 0.4 ? Math.min(lastLoud, wordEnd + 0.12) + 0.04 : wordEnd + 0.1
      await run('ffmpeg', ['-y', '-i', raw, '-af', `atrim=end=${end.toFixed(3)},afade=t=out:st=${(end - 0.07).toFixed(3)}:d=0.07${speed ? `,atempo=${speed}` : ''}`, '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', f])
      await fs.rm(raw)
      index.push({ n, who: line.who, scene: line.scene, hash, seconds: +(await dur(f)).toFixed(3) })
      console.log(`::notice::${slug} ${n} (${line.who}) ${index.at(-1).seconds}s`)
    }
    await fs.writeFile(`${dir}/index.json`, JSON.stringify(index, null, 1) + '\n')
  }
} finally {
  for (const id of added) await el(`/v1/voices/${id}`, { method: 'DELETE' }).catch(() => {})
}
