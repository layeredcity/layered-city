// Thread and artwork photos (src/data/thread-photos.json), with paths the iOS
// app can load. See remote.js.
import raw from '../data/thread-photos.json'
import { IS_NATIVE, remote } from './remote'

const PHOTOS = IS_NATIVE
  ? Object.fromEntries(Object.entries(raw).map(([k, p]) => [k, p && typeof p === 'object' ? { ...p, src: remote(p.src) } : p]))
  : raw
export default PHOTOS

// Small bundled copies of thread cover photos (scripts/thread-thumbs.mjs):
// for lists, cards, and as a placeholder behind the full photo. They ship
// inside the app too, so they show at once.
import thumbs from '../data/thread-thumbs.json'
export const threadThumb = key => thumbs[key] || PHOTOS[key]?.src || ''
