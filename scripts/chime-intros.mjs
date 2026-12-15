// Mixes the opening chime into the start of each narrated thread's intro, so
// the title can come in under the chime's fade without a second audio player.
// For every public/audio/<dir>/index.json, writes 0c-<id>.mp3 next to the
// intro (segment 0): the chime, then the intro starting LEAD seconds in. The
// file name follows the intro's, so a re-recorded intro gets a new mix and the
// old one is removed. index.json records it as segments[0].chimed = { file,
// lead }; the player plays it when narration starts from the top and shifts
// the sentence timings by `lead`. Needs no API key; uses ffmpeg only.
import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'

const LEAD = 2.4 // seconds of chime before the title (its fade ends at about 2.9 s)
const CHIME_VOLUME = 0.7
const ROOT = 'public/audio'
const run = args => new Promise((res, rej) => execFile('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', ...args], { timeout: 120000 }, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)))
const exists = f => fs.access(f).then(() => true, () => false)

let made = 0
for (const dir of await fs.readdir(ROOT)) {
  const idxPath = `${ROOT}/${dir}/index.json`
  const idx = await fs.readFile(idxPath, 'utf8').then(JSON.parse, () => null)
  const seg = idx?.segments?.[0]
  if (!seg?.file) continue
  const file = seg.file.replace(/^0-/, '0c-')
  if (file === seg.file) continue
  const ok = seg.chimed?.file === file && seg.chimed.lead === LEAD && await exists(`${ROOT}/${dir}/${file}`)
  if (!ok) {
    const ms = Math.round(LEAD * 1000)
    await run(['-i', `${ROOT}/chime.mp3`, '-i', `${ROOT}/${dir}/${seg.file}`, '-filter_complex',
      `[0]volume=${CHIME_VOLUME},aformat=channel_layouts=mono[c];[1]aformat=channel_layouts=mono,adelay=${ms}[d];[c][d]amix=inputs=2:duration=longest:normalize=0[out]`,
      '-map', '[out]', '-c:a', 'libmp3lame', '-b:a', '128k', '-ar', '44100', `${ROOT}/${dir}/${file}`])
    seg.chimed = { file, lead: LEAD }
    await fs.writeFile(idxPath, JSON.stringify(idx, null, 1))
    made++
  }
  for (const f of await fs.readdir(`${ROOT}/${dir}`)) {
    if (f.startsWith('0c-') && f !== file) await fs.rm(`${ROOT}/${dir}/${f}`, { force: true })
  }
}
console.log(`chimed intros made: ${made}`)
