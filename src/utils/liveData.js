// Live data for the iOS app. The app bundles the data files below, and the
// website publishes the same files at /data/v1/ (see liveData in
// vite.config.js). On launch the app applies any newer copies it downloaded
// earlier, then checks the website for changes in the background and stores
// them for the next launch. So edits to threads, their photos, landmarks,
// events, and cover lists reach the app without an app update.
//
// The newer copies replace the contents of the imported objects in place,
// before App.jsx and the modules it imports run (main.jsx waits for
// applyLiveData before importing App), so every module sees them.
// On the website this does nothing: the site is rebuilt with each change.
import { IS_NATIVE, remote } from './remote'
import BUNDLED from 'virtual:data-hashes'
import threads from '../data/threads.json'
import threadPhotos from '../data/thread-photos.json'
import threadPhotoLabels from '../data/thread-photo-labels.json'
import threadThumbs from '../data/thread-thumbs.json'
import landmarks from '../data/landmarks.json'
import landmarkPhotos from '../data/landmark-photos.json'
import events from '../data/events.json'
import covers from '../data/covers.json'
import foodImages from '../data/food-images.json'
import foodAudio from '../data/food-audio.json'
import wordAudio from '../data/word-audio.json'
import storyArtworks from '../data/story-artworks.json'
import storyTakes from '../data/story-takes.json'
import heroCredits from '../data/hero-credits.json'
import omdb from '../data/omdb.json'
import bookshopMissing from '../data/bookshop-missing.json'
import goodreadsMissing from '../data/goodreads-missing.json'
import audioMinutes from 'virtual:audio-minutes'

const SETS = {
  threads, 'thread-photos': threadPhotos, 'thread-photo-labels': threadPhotoLabels, 'thread-thumbs': threadThumbs,
  landmarks, 'landmark-photos': landmarkPhotos, events, covers, 'food-images': foodImages, 'food-audio': foodAudio,
  'word-audio': wordAudio, 'story-artworks': storyArtworks, 'story-takes': storyTakes, 'hero-credits': heroCredits,
  omdb, 'bookshop-missing': bookshopMissing, 'goodreads-missing': goodreadsMissing, 'audio-minutes': audioMinutes,
}
const BASE = '/data/v1/'

// A tiny IndexedDB store: name -> { hash, data }. localStorage is too small.
const DB = 'lc-live-data', STORE = 'files'
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function readAll() {
  const d = await db()
  return new Promise((resolve, reject) => {
    const out = {}
    const req = d.transaction(STORE).objectStore(STORE).openCursor()
    req.onsuccess = () => {
      const c = req.result
      if (!c) return resolve(out)
      out[c.key] = c.value
      c.continue()
    }
    req.onerror = () => reject(req.error)
  })
}
async function write(name, value) {
  const d = await db()
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, 'readwrite')
    if (value === undefined) tx.objectStore(STORE).delete(name)
    else tx.objectStore(STORE).put(value, name)
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
}

// Swap the contents of an imported array or object, keeping its identity.
function replace(target, data) {
  if (Array.isArray(target)) {
    if (!Array.isArray(data) || !data.length) return false
    target.length = 0
    for (const x of data) target.push(x)
    return true
  }
  if (!target || typeof target !== 'object' || !data || typeof data !== 'object' || Array.isArray(data)) return false
  for (const k of Object.keys(target)) delete target[k]
  Object.assign(target, data)
  return true
}

let stored = {}

// Apply the copies downloaded on an earlier launch. Never waits long: if the
// store is slow or broken, the app starts with its bundled data.
export async function applyLiveData() {
  if (!IS_NATIVE || typeof indexedDB === 'undefined') return
  try {
    stored = await Promise.race([readAll(), new Promise(r => setTimeout(() => r(null), 1500))]) || {}
  } catch { stored = {} }
  for (const [name, entry] of Object.entries(stored)) {
    // A copy that matches the bundle (the app was updated since) is dropped.
    if (!SETS[name] || !entry || entry.hash === BUNDLED[name]) continue
    try { replace(SETS[name], entry.data) } catch { /* keep the bundled copy */ }
  }
}

// Download changed files for the next launch.
export async function refreshLiveData() {
  if (!IS_NATIVE || typeof indexedDB === 'undefined') return
  try {
    const index = await fetch(remote(BASE + 'index.json'), { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null))
    if (!index) return
    for (const [name, hash] of Object.entries(index)) {
      if (!SETS[name] || typeof hash !== 'string') continue
      if (hash === BUNDLED[name]) {
        if (stored[name]) await write(name, undefined)
        continue
      }
      if (stored[name]?.hash === hash) continue
      const data = await fetch(remote(BASE + name + '.json'), { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null))
      if (data && typeof data === 'object' && Array.isArray(data) === Array.isArray(SETS[name])) await write(name, { hash, data })
    }
  } catch { /* try again next launch */ }
}
