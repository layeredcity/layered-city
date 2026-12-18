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

// The eight line colors, in order. A thread keeps the same color everywhere.
export const LINE_COLORS = ['#3CC7A6', '#F2A541', '#8E7CF0', '#F2665A', '#4FA8F0', '#E87BB3', '#A8D45A', '#D9C39A']

const list = [...WORLD, ...(Array.isArray(ALL) ? ALL : ALL.threads)]
export const THREADS = Object.fromEntries(list.map((t, i) => [t.slug, { ...t, color: LINE_COLORS[i % LINE_COLORS.length] }]))

// Sections in the order their kinds first appear; the city histories last.
const order = []
for (const t of list) { const k = sectionOf(t); if (!order.includes(k)) order.push(k) }
export const SECTIONS = [...order.filter(k => k !== 'Cities'), 'Cities'].map(name => ({
  name, slug: slug(name), threads: list.filter(t => sectionOf(t) === name).map(t => t.slug),
}))
function sectionOf(t) { return t.world ? 'Around the world' : t.kind === 'City' ? 'Cities' : t.kind }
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
