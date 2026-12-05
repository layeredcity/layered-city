// Auditions for the Words voices of the fifteen newer cities. Each candidate
// reads three of the city's own phrases, the way the real Words audio is made
// (eleven_v3 with the city's language, slowed to 0.9), so Ryan can choose one
// voice per city by ear. Picks then go in voices/chosen.json.
//
// Candidates: the voice shortlist (voices/shortlist-new-cities.json), kept only
// when the voice says it is a native speaker; then a text search of the voice
// library for each language; then, where the library has few or none, the
// voice already chosen for a neighboring language.
//
// Writes voices/word-auditions/<city>/<n>-<k>.mp3 and voices/word-auditions.json.
// About 3,000 characters for all fifteen cities. Runs in .github/workflows/word-auditions.yml.
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'

const KEY = process.env.ELEVENLABS_API_KEY
if (!KEY) { console.log('::error::ELEVENLABS_API_KEY is not set'); process.exit(1) }
const PER_CITY = 4
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')
const short = JSON.parse(await fs.readFile(path.join(ROOT, 'voices', 'shortlist-new-cities.json'), 'utf8')).cities
const chosen = JSON.parse(await fs.readFile(path.join(ROOT, 'voices', 'chosen.json'), 'utf8'))

// lang: code for the model. native: words a native speaker's description uses.
// search: library text searches. fallback: chosen voices of nearby languages.
const CITIES = {
  Granada:   { lang: 'es', native: ['spain', 'españ', 'castil', 'andal'], search: ['andaluz'] },
  Porto:     { lang: 'pt', native: ['portugal', 'european portuguese', 'pt-pt', 'portuguese from portugal'], search: [] },
  Bordeaux:  { lang: 'fr', native: ['french', 'français', 'france'], search: ['bordeaux'] },
  Lyon:      { lang: 'fr', native: ['french', 'français', 'france'], search: ['lyon'] },
  Nice:      { lang: 'fr', native: ['french', 'français', 'france'], search: ['provence', 'marseille'] },
  Bruges:    { lang: 'nl', native: ['flemish', 'vlaams', 'belgi'], search: [] },
  Salzburg:  { lang: 'de', native: ['austria', 'österreich'], search: [] },
  Ljubljana: { lang: 'sl', native: ['sloven'], search: ['slovenian', 'slovenščina', 'slovenski'], fallback: ['Belgrade'] },
  Dubrovnik: { lang: 'hr', native: ['croat', 'hrvat'], search: ['croatian', 'hrvatski', 'dalmatian'] },
  Sarajevo:  { lang: 'bs', native: ['bosn', 'bosanski'], search: ['bosnian', 'bosanski'], fallback: ['Belgrade'] },
  Sofia:     { lang: 'bg', native: ['bulgar', 'българ'], search: [] },
  Valletta:  { lang: 'mt', native: ['malt'], search: ['maltese', 'malti'], fallback: ['Rome', 'London'] },
  Vilnius:   { lang: 'lt', native: ['lithuan', 'lietuv'], search: ['lithuanian'], fallback: ['Warsaw'] },
  Riga:      { lang: 'lv', native: ['latvi', 'latvie'], search: ['latvian'], fallback: ['Warsaw'] },
  Tallinn:   { lang: 'et', native: ['estonia', 'eesti'], search: ['estonian'], fallback: ['Helsinki'] },
}

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function el(p, opts = {}) {
  for (let i = 0; i < 5; i++) {
    const res = await fetch('https://api.elevenlabs.io' + p, { ...opts, headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) } }).catch(() => null)
    if (!res || res.status === 429 || res.status >= 500) { await sleep(3000 * (i + 1)); continue }
    return res
  }
  throw new Error('ElevenLabs kept failing: ' + p)
}
const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)))
const describe = v => [v.name, v.accent, v.description, v.descriptive, ...(v.verified_languages || []).flatMap(l => [l.accent, l.locale, l.language])].filter(Boolean).join(' ').toLowerCase()

// Voices are added to the account only while they read (Starter plans hold 10).
const mine = new Set(((await (await el('/v1/voices')).json()).voices || []).map(v => v.voice_id))
const added = []
async function useVoice(id, owner, name) {
  if (mine.has(id)) return id
  const r = await el(`/v1/voices/add/${owner}/${id}`, { method: 'POST', body: JSON.stringify({ new_name: `LC audition – ${name}`.slice(0, 100) }) })
  if (!r.ok) throw new Error(`add ${name}: ${r.status} ${(await r.text()).slice(0, 200)}`)
  const vid = (await r.json()).voice_id || id
  mine.add(vid); added.push(vid); return vid
}
async function dropAdded() { while (added.length) { const id = added.pop(); await el(`/v1/voices/${id}`, { method: 'DELETE' }).catch(() => {}); mine.delete(id) } }

const TMP = await fs.mkdtemp(path.join(os.tmpdir(), 'audition-'))
async function say(voiceId, text, lang) {
  const spoken = /[.!?…;:]$/.test(text) ? text : text + '.'
  let r = await el(`/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`, { method: 'POST', body: JSON.stringify({ text: spoken, model_id: 'eleven_v3', language_code: lang, seed: 7 }) })
  let note = ''
  if (!r.ok) { // a language the model doesn't take by code: let it guess from the text
    note = `no language code (${r.status})`
    r = await el(`/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`, { method: 'POST', body: JSON.stringify({ text: spoken, model_id: 'eleven_v3', seed: 7 }) })
  }
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
  const raw = path.join(TMP, `${Math.random()}.mp3`), out = raw + '.out.mp3'
  await fs.writeFile(raw, Buffer.from(await r.arrayBuffer()))
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,atempo=0.9,loudnorm=I=-17:TP=-1,adelay=60,apad=pad_dur=0.25', '-ac', '1', '-b:a', '64k', out])
  return { buf: await fs.readFile(out), note }
}

const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')
const result = {}
let chars = 0
try {
  for (const [city, cfg] of Object.entries(CITIES)) {
    const words = JSON.parse(await fs.readFile(path.join(ROOT, 'src', 'data', 'words', `${slug(city)}.json`), 'utf8')).words
    // Three phrases: the first word, a short phrase, and the longest early entry.
    const early = words.slice(0, 20).map(w => w.local).filter(t => t.length <= 45)
    const phrases = [...new Set([early[0], early.find(t => t.includes(' ')) || early[1], [...early].sort((a, b) => b.length - a.length)[0]])].filter(Boolean)

    const cands = []
    const push = c => { if (cands.length < PER_CITY && !cands.some(x => x.voice_id === c.voice_id)) cands.push(c) }
    for (const c of short[city]?.candidates || []) if (cfg.native.some(k => describe(c).includes(k))) push({ ...c, owner: c.public_owner_id, why: 'shortlist' })
    for (const term of cfg.search) {
      if (cands.length >= PER_CITY) break
      const d = await (await el('/v1/shared-voices?' + new URLSearchParams({ search: term, page_size: '50', sort: 'usage_character_count_1y' }))).json()
      for (const v of d.voices || []) if (cfg.native.some(k => describe(v).includes(k)) && !((v.rate || 1) > 1 || v.fiat_rate)) push({ voice_id: v.voice_id, owner: v.public_owner_id, name: v.name, gender: v.gender, accent: v.accent, description: (v.description || '').slice(0, 200), why: `library search “${term}”` })
    }
    for (const f of cfg.fallback || []) push({ voice_id: chosen[f].voice_id, owner: chosen[f].owner, name: chosen[f].name, description: `The voice chosen for ${f}.`, why: `fallback: ${f}’s voice` })

    result[city] = { lang: cfg.lang, phrases, candidates: [] }
    await fs.mkdir(path.join(ROOT, 'voices', 'word-auditions', slug(city)), { recursive: true })
    for (const [n, c] of cands.entries()) {
      const entry = { name: c.name, voice_id: c.voice_id, owner: c.owner, gender: c.gender || null, accent: c.accent || null, description: c.description || '', why: c.why, clips: [], notes: [] }
      try {
        const vid = await useVoice(c.voice_id, c.owner, c.name)
        for (const [k, t] of phrases.entries()) {
          const { buf, note } = await say(vid, t, cfg.lang)
          chars += t.length + 1
          const file = `word-auditions/${slug(city)}/${n + 1}-${k + 1}.mp3`
          await fs.writeFile(path.join(ROOT, 'voices', file), buf)
          entry.clips.push(file); if (note) entry.notes.push(note)
        }
      } catch (e) { entry.notes.push(String(e.message).slice(0, 200)); console.log(`::warning::${city} ${c.name}: ${String(e.message).slice(0, 200)}`) }
      result[city].candidates.push(entry)
      if (added.length >= 6) await dropAdded()
    }
    console.log(`::notice::${city}: ${result[city].candidates.length} voices, ${phrases.length} phrases`)
  }
} finally { await dropAdded() }
await fs.writeFile(path.join(ROOT, 'voices', 'word-auditions.json'), JSON.stringify({ generated: new Date().toISOString(), characters: chars, cities: result }, null, 1) + '\n')
console.log(`::notice::${chars} characters`)
