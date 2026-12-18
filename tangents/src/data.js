// Everything Tangents shows comes from Layered City's own data: the threads
// (src/data/threads.json), their photos, and the narration index files.
// Nothing here is edited by hand.
import ALL from '../../src/data/threads.json'
import PHOTOS from '../../src/data/thread-photos.json'
import COVERS from '../../src/data/covers.json'
// Threads written for Tangents alone, free of Layered City's Europe-only
// rule. They live here, not in src/data/threads.json, so Layered City never
// shows them. Their media are listed in world-stories.json, not Contentful.
import WORLD from './data/world-threads.json'
import WORLD_STORIES from './data/world-stories.json'

// One color per section, like the lines on a subway map: every thread in a
// section shares its color. Colors run through the rainbow in section order,
// red at the top to pink at the bottom.
const RAINBOW = ['#F2665A', '#FF8A3D', '#F2A541', '#F5D547', '#A8D45A', '#5CCB7A', '#3CC7A6', '#4FD6E0', '#4FA8F0', '#7C8CFF', '#A07CF0', '#C77DDB', '#E87BB3']

// A world thread can replace a Layered City thread on the same subject
// (`replaces`): it takes that thread's place in its section, and the
// Europe-only version is left out of Tangents.
const base = Array.isArray(ALL) ? ALL : ALL.threads
const byReplaced = Object.fromEntries(WORLD.filter(w => w.replaces).map(w => [w.replaces, w]))
const list = [...WORLD.filter(w => !w.replaces), ...base.map(t => byReplaced[t.slug] || t)]
function sectionOf(t) { return t.kind === 'City' ? 'Cities' : t.kind || 'Around the world' }

// Sections in alphabetical order, and the threads in each section too.
// Sorting ignores a leading “The” or “A”, so The Habsburgs files under H.
const sortKey = t => t.replace(/^(the|a|an) /i, '')
const byTitle = (a, b) => sortKey(a.title).localeCompare(sortKey(b.title), 'en', { numeric: true })
const names = [...new Set(list.map(sectionOf))].sort((a, b) => a.localeCompare(b, 'en'))
export const SECTIONS = names.map((name, i) => ({
  name, slug: slug(name), color: RAINBOW[i % RAINBOW.length],
  threads: list.filter(t => sectionOf(t) === name).sort(byTitle).map(t => t.slug),
}))
const colorOf = Object.fromEntries(SECTIONS.map(s => [s.name, s.color]))
export const THREADS = Object.fromEntries(list.map(t => [t.slug, { ...t, section: sectionOf(t), color: colorOf[sectionOf(t)] }]))
function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }

// Crossings: two threads cross at a chapter when both use the same story
// (the same podcast episode, book, video, or song).
const byStory = {}
for (const t of list) for (const c of t.chapters) for (const s of c.stories || []) (byStory[s] ||= new Set()).add(t.slug)
export function crossingsAt(slugName, i) {
  const out = new Set()
  for (const s of THREADS[slugName].chapters[i].stories || []) for (const o of byStory[s] || []) if (o !== slugName) out.add(o)
  return [...out].sort((a, b) => THREADS[a].title.localeCompare(THREADS[b].title))
}
export function crossingCount(slugName) {
  return THREADS[slugName].chapters.filter((_, i) => crossingsAt(slugName, i).length).length
}

// In lists, a city history is named by its city alone (“Lisbon”, not
// “A short history of Lisbon”), since it already sits under Cities.
export function listTitle(t) { return t.title.replace(/^A short history of /, '') }

export function photo(key) { return key && PHOTOS[key] ? PHOTOS[key] : null }
export function cover(slugName) { return photo(THREADS[slugName].image) }

export function storyCover(id, channelId) {
  const h = COVERS.story?.[id]
  if (h) return `/covers/story/${id}-${h}.webp`
  const c = channelId && COVERS.channel?.[channelId]
  return c ? `/covers/channel/${channelId}-${c}.webp` : null
}

// Stories (the media under each chapter), loaded once from the snapshot the
// main site already serves.
let storiesPromise
export function loadStories() {
  storiesPromise ||= fetch('/content/thread-stories.json').then(r => r.json()).then(d => {
    const map = {}
    for (const it of d.items || []) {
      const f = it.fields, ch = f.channel?.fields || {}
      map[it.sys.id] = {
        id: it.sys.id, title: f.storyTitle, url: f.mediaUrl,
        type: (f.mediaType || ch.mediaType || '').toLowerCase(),
        source: ch.channelName || f.creatorName || '',
        minutes: f.numberOfMinutes || null,
        cover: storyCover(it.sys.id, f.channel?.sys?.id),
      }
    }
    for (const [id, st] of Object.entries(WORLD_STORIES)) map[id] = { id, cover: null, ...st }
    return map
  }).catch(() => ({ ...WORLD_STORIES }))
  return storiesPromise
}

// Narration for a thread, if it has been recorded: { segments: [{ file, dur, marks, chimed }] }.
const narration = {}
export function loadNarration(slugName) {
  narration[slugName] ||= fetch(`/audio/${slugName}/index.json`).then(r => (r.ok ? r.json() : null)).catch(() => null)
  return narration[slugName]
}
