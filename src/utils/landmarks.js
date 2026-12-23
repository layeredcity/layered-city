// Landmarks (pilot, Vienna only): places where several stories are pinned,
// grouped so they read as one place on the map and in their own section.
// Defined by hand in src/data/landmarks.json; a story belongs to a landmark
// when its pin's place name is one of that landmark's `places`. Only
// landmarks with at least MIN_STORIES stories are shown; no empty landmarks.
import data from '../data/landmarks.json'
import photos from '../data/landmark-photos.json'
import { remote } from './remote'
const remotePhoto = p => (p ? { ...p, src: remote(p.src) } : null)

const citySlug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const MIN_STORIES = 2

// Place names are matched loosely, so that a story pinned at “St. Paul’s
// Cathedral” or “Shakespeare’s Globe theater” still counts toward a landmark
// listed as “St Paul’s Cathedral” or “… theatre”: case, periods, and British
// spellings are ignored.
const placeKey = s => (s || '').toLowerCase().replace(/\./g, '')
  .replace(/theatre/g, 'theater').replace(/harbour/g, 'harbor').replace(/centre/g, 'center').replace(/colour/g, 'color')
  .replace(/\s+/g, ' ').trim()

export function cityLandmarks(cityName, stories) {
  const defs = data[cityName]
  if (!defs || !stories?.length) return []
  return defs.map(def => {
    const keys = new Set(def.places.map(placeKey))
    const members = stories.filter(s => s.location && keys.has(placeKey(s.locationName)))
    // A landmark with Ryan’s take needs only one story.
    if (members.length < (def.take?.text ? 1 : MIN_STORIES)) return null
    const pts = members.map(s => ({ lat: s.location.lat ?? s.location.coordinates?.[1], lon: s.location.lon ?? s.location.coordinates?.[0] }))
    const lat = pts.reduce((a, p) => a + p.lat, 0) / pts.length
    const lon = pts.reduce((a, p) => a + p.lon, 0) / pts.length
    return {
      id: 'landmark-' + def.id,
      mediaType: 'landmark',
      title: def.name,
      description: def.description,
      location: { lat, lon },
      locationName: def.name,
      landmark: { ...def, members, photo: remotePhoto(photos[`${citySlug(cityName)}/${def.id}`]) },
    }
  }).filter(Boolean).sort((a, b) => b.landmark.members.length - a.landmark.members.length)
}

// "11 stories · 5 videos, 3 podcasts, 2 books, 1 movie"
const NOUN = { video: ['video', 'videos'], podcast: ['podcast', 'podcasts'], book: ['book', 'books'], movie: ['movie', 'movies'], tv: ['TV show', 'TV shows'], music: ['song', 'songs'], audiotour: ['tour', 'tours'] }
export function landmarkSummary(lm) {
  const counts = {}
  lm.members.forEach(s => { const t = (s.mediaType || '').toLowerCase(); counts[t] = (counts[t] || 0) + 1 })
  const parts = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${n} ${(NOUN[t] || [t, t + 's'])[n === 1 ? 0 : 1]}`)
  return `${lm.members.length} stories · ${parts.join(', ')}`
}
