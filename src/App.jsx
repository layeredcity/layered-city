import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef, cloneElement, Fragment, createContext, useContext } from 'react'
import { flushSync, createPortal } from 'react-dom'
import MediaModal, { getYouTubeEmbedUrl } from './components/MediaModal'
import './App.css'
import { fetchCities, fetchStoriesForCity, fetchFoodsForCity, fetchWordsForCity } from './utils/contentful'
import { groupWords, preambleBullets, cityLanguage, SLOT_NOTE } from './utils/words'
import { fetchOmdbData } from './utils/omdb'
import omdbSnapshot from './data/omdb.json'
// Ryan’s take on individual stories, by Contentful story ID: { id: { title, text } }.
// The title is only there to make the file readable.
import STORY_TAKES from './data/story-takes.json'
import { fetchBook } from './utils/bookcover'
import MapboxMap from './components/MapboxMap'
import MiniMap from './components/MiniMap'
import ThreadView from './components/ThreadView'
import THREADS_DATA from './data/threads.json'
import { smartQuotes } from './utils/smartQuotes'
import THREAD_PHOTOS from './utils/threadPhotos'
import { threadThumb } from './utils/threadPhotos'
import BOOKSHOP_MISSING_JSON from './data/bookshop-missing.json'
import GOODREADS_MISSING_JSON from './data/goodreads-missing.json'
import { IS_NATIVE, remote } from './utils/remote'
import STORY_ARTWORKS from './data/story-artworks.json'
import HERO_CREDITS from './data/hero-credits.json'
import { creditName } from './utils/credit'
import AUDIO_MINUTES from 'virtual:audio-minutes'
import ABOUT, { TIP_URL, TIP_TEXT } from './data/about'
import { trackPageview } from './utils/analytics'
import { MUSIC_GLYPH_PATH, MUSIC_GLYPH_VIEWBOX } from './mediaGlyphs'
import { sizedAsset, squareAsset } from './utils/images'
import { cityLandmarks, landmarkSummary } from './utils/landmarks'
import { ACCOUNTS_ON, useAccount } from './utils/account'
import { AccountPage, Avatar, SaveButton, SignInSheet } from './components/Account'
import { cityItem, storyItem } from './utils/saveItems'
import SwipeSave from './components/SwipeSave'
import { upcomingEvents, eventsUpdated, groupEvents, eventDateBadge, eventDateText, eventStories, EVENT_GROUPS, eventGroupOf } from './utils/events'
import { currencyForCountry, fetchUsdRates, BASE_CURRENCIES, BASE_NOTES, BASE_LABEL } from './utils/currency'

// Shared quality-tier names, indexed by tier 1–5 (tier 0 = unrated, no label).
// Used for movie/TV IMDb tiers and book Goodreads tiers alike, so the two
// sections read consistently.
const QUALITY_LABELS = ['', 'Fair', 'Decent', 'Good', 'Very good', 'Top rated']


// Thread copy with typographic quotes; slugs and image file names stay as written.
// Threads marked `draft` stay hidden unless the address has ?drafts, so new
// threads can be reviewed on the live site before they're listed.
const SHOW_DRAFTS = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('drafts')
const ALL_THREADS = THREADS_DATA.filter(t => !t.draft || SHOW_DRAFTS).map(t => JSON.parse(JSON.stringify(t), (k, v) => (typeof v === 'string' && k !== 'slug' && k !== 'image' ? smartQuotes(v) : v)))
// A city's short history (kind "City", with a `home` city) is built and played
// like a thread, but it is opened from its city's page and kept out of the
// Threads list, the thread counts, and the thread map.
const CITY_STORIES = Object.fromEntries(ALL_THREADS.filter(t => t.kind === 'City').map(t => [t.home, t]))
const THREADS = ALL_THREADS.filter(t => t.kind !== 'City')

// Threads for the home list, grouped under their kind in the order the
// kinds first appear in threads.json.
const THREAD_GROUPS = Object.entries(THREADS.reduce((g, t) => { (g[t.kind] ||= []).push(t); return g }, {}))

function imdbToQualityRating(imdbRating) {
  const r = parseFloat(imdbRating)
  if (isNaN(r)) return null
  if (r >= 8.0) return 5
  if (r >= 7.0) return 4
  if (r >= 6.0) return 3
  if (r >= 5.0) return 2
  return 1
}

// Map a Goodreads average (0–5) to the same 1–5 quality tiers. Goodreads
// scores cluster tightly (most titles 3.6–4.3), so the cutoffs are calibrated
// to that band rather than evenly across 0–5. Returns null when unrated.
function goodreadsToQualityRating(goodreadsRating) {
  const r = parseFloat(goodreadsRating)
  if (isNaN(r)) return null
  if (r >= 4.2) return 5
  if (r >= 4.0) return 4
  if (r >= 3.8) return 3
  if (r >= 3.6) return 2
  return 1
}

// Map a VoiceMap tour rating (0–5) to the same 1–5 quality tiers. Tour ratings
// skew high (buyers rate tours they chose), clustering ~4.3–5.0, so the cutoffs
// sit in that band rather than spread evenly. Returns null when unrated.
// Tours are ranked by a lower-confidence-bound on the rating, not the raw
// VoiceMap star. We subtract an uncertainty penalty that shrinks as the rating
// count grows:
//   score = R − PENALTY / √n
// The penalty can only ever LOWER a score, never raise it, so uncertainty is
// always a cost. This fixes both failure modes of shrink-toward-the-mean: a
// lone 5.0 can't top a well-reviewed 4.8 (thin high ratings are penalized), and
// a thinly-rated 3.6 can't be inflated above a 4.1 with more ratings (thin low
// ratings are NOT lifted toward the average). A high-volume tour is barely
// penalized (√1098 ≈ 0.02); a 1-rating tour loses the full PENALTY. Thresholds
// are calibrated to this scale — a high-volume 4.8 lands ~4.78 — so they do NOT
// match the raw 4.8/4.6/… cutoffs used for the star display. The raw star is
// still shown verbatim in TourRating; only the ranking uses this score.
const TOUR_RATING_PENALTY = 0.6

function tourRatingScore(rating, numberOfRatings) {
  const r = parseFloat(rating)
  if (isNaN(r)) return null
  const v = parseInt(numberOfRatings) || 0
  return r - TOUR_RATING_PENALTY / Math.sqrt(Math.max(v, 1))
}

function tourToQualityRating(rating, numberOfRatings) {
  const s = tourRatingScore(rating, numberOfRatings)
  if (s == null) return null
  if (s >= 4.72) return 5
  if (s >= 4.45) return 4
  if (s >= 4.10) return 3
  if (s >= 3.70) return 2
  return 1
}

// Goodreads averages always show two decimals (4.00, not 4) so a column of
// ratings lines up cleanly.
const formatGoodreads = r => Number(r).toFixed(2)

// Great-circle distance between two points, in km.
function distanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(a))
}

function slugify(name) {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
}

const FILTERS = [
  { label: 'All',              types: ['podcast', 'video', 'movie', 'tv', 'music', 'book', 'speak', 'audiotour'] },
  { label: 'Books',            group: 'media', types: ['book'],         emptyLabel: 'books',            icon: 'book',    unitSingular: 'book',    unitPlural: 'books',   alwaysShow: true, blurb: 'Novels and nonfiction about {city}' },
  // Food is not a story: it comes from its own `food` content type, carries no
  // location, and reads as a flat list rather than opening a detail modal. The
  // empty `types` keeps it out of every story filter. Like Tours it has no
  // alwaysShow, so a city with no dishes doesn't advertise the section at all.
  // Events is a pilot (Vienna, Berlin, London, Paris, Rome): a weekly-refreshed list of what's on,
  // read from src/data/events.json rather than Contentful. Hidden for cities
  // with nothing upcoming; past events drop off on their own.
  { label: 'Events',           group: 'deeper', types: [], events: true, emptyLabel: 'events',           icon: 'events',  unitSingular: 'event',   unitPlural: 'events',  blurb: 'What’s on in {city}' },
  { label: 'Food',             group: 'deeper', types: [], food: true,   emptyLabel: 'dishes',           icon: 'food',    unitSingular: 'dish',    unitPlural: 'dishes',  blurb: 'What to eat in {city}' },
  // Landmarks is a pilot (Vienna only): places where several stories are
  // pinned, grouped into one map pin and one row. Hidden when a city has none.
  { label: 'Landmarks', group: 'deeper', types: [], landmarks: true, emptyLabel: 'landmarks', icon: 'landmark', unitSingular: 'landmark', unitPlural: 'landmarks', blurb: 'Places in {city} with the most stories' },
  { label: 'Movies',           group: 'media', types: ['movie'],        emptyLabel: 'movies',           icon: 'movie',   unitSingular: 'movie',   unitPlural: 'movies',  alwaysShow: true, blurb: '{city} on the big screen' },
  { label: 'Music',            group: 'media', types: ['music'],        emptyLabel: 'music',            icon: 'music',   unitSingular: 'song',    unitPlural: 'songs',   alwaysShow: true, blurb: 'A portrait of {city} through its songs' },
  { label: 'Podcasts',         group: 'media', types: ['podcast'],      emptyLabel: 'podcast episodes', icon: 'podcast', unitSingular: 'episode', unitPlural: 'episodes', alwaysShow: true, blurb: 'Episodes about {city}' },
  // No alwaysShow: unlike the other sections, Tours is hidden entirely for a
  // city with zero tours (rather than showing "Coming soon"), and reappears
  // automatically once that city has at least one published tour.
  // Threads: the cross-city stories that have a chapter in this city. Rows
  // open the thread at its start; each says which chapter happens here.
  { label: 'Threads', group: 'deeper', types: [], threads: true, emptyLabel: 'threads', icon: 'thread', unitSingular: 'thread', unitPlural: 'threads', blurb: 'Stories that pass through {city}' },
  { label: 'Tours',            group: 'deeper', types: ['audiotour'],    emptyLabel: 'tours',            icon: 'audiotour', unitSingular: 'tour', unitPlural: 'tours', blurb: 'Expert-led audio tours of {city}' },
  // No alwaysShow: TV coverage is spotty, so a city with no shows hides the
  // section entirely rather than advertising "Coming soon".
  // TV section hidden for now; shows are filtered out in fetchStoriesForCity.
  { label: 'TV', hidden: true, group: 'media', types: ['tv'],           emptyLabel: 'TV',               icon: 'tv',      unitSingular: 'show',    unitPlural: 'shows',   blurb: '{city} on the small screen' },
  { label: 'Videos',           group: 'media', types: ['video'],        emptyLabel: 'short videos',     icon: 'video',   unitSingular: 'video',   unitPlural: 'videos',  alwaysShow: true, blurb: 'The best of {city} on YouTube' },
  // Words is its own `word` content type (a per-city phrasebook), not stories.
  // Empty `types` keeps it out of every story filter; `words: true` routes it to
  // the phrasebook panel. Gated on the city's wordsPublished flag.
  { label: 'Words',            group: 'deeper', types: [], words: true,   emptyLabel: 'words',            icon: 'words',   unitSingular: 'phrase',  unitPlural: 'phrases', alwaysShow: true, blurb: 'Learn enough {language} to be polite' },
]

// One pithy line per section, count + connector + city (e.g. "15 dishes to eat
// in Budapest"). Kept short deliberately — it must stay on a single line.
const SECTION_CONNECTOR = {
  Books: 'about', Events: 'coming up in', Landmarks: 'with stories in', Food: 'to eat in', Movies: 'set in', Music: 'from',
  Podcasts: 'about', Threads: 'that pass through', Tours: 'of', TV: 'set in', Videos: 'about',
}
function sectionLine(filter, count, city) {
  if (count === 0) return 'Coming soon'
  const unit = count === 1 ? filter.unitSingular : filter.unitPlural
  if (filter.words) return `${count} ${unit} in ${cityLanguage(city.name) || city.name}`
  // Shorter lines for the two longest, so they fit on one line in the panel.
  if (filter.landmarks) return `${count} notable ${count === 1 ? 'place' : 'places'} in ${city.name}`
  if (filter.threads) return `${count} that ${count === 1 ? 'passes' : 'pass'} through ${city.name}`
  return `${count} ${unit} ${SECTION_CONNECTOR[filter.label] || 'about'} ${city.name}`
}

// The overview splits into two: media made *about* the city, and the things
// that get you into it. A group with nothing in it renders no heading.
const OVERVIEW_GROUPS = [
  { key: 'media',  heading: city => `Media about ${city}` },
  { key: 'deeper', heading: city => `Go deeper in ${city}` },
]

// Small filled glyphs for landmark types (24×24).
const LANDMARK_ICONS = {
  museum: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.5 1.5 7v2.5h21V7L12 1.5ZM3.5 11h3v7.5h-3V11Zm5 0h3v7.5h-3V11Zm4.99 0h3v7.5h-3V11Zm5.01 0h3v7.5h-3V11ZM1.5 20h21v2.5h-21V20Z"/></svg>,
  church: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11 1h2v2.5h2v2h-2v2.4l5 3.6V23h-4.5v-5a1.5 1.5 0 0 0-3 0v5H6V11.5l5-3.6V5.5H9v-2h2V1Z"/></svg>,
  palace: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2 9 5.5V8h6V5.5L12 2ZM1 9.5h4V7l2 1.5V10h10V8.5L19 7v2.5h4V23h-8.5v-5a2.5 2.5 0 0 0-5 0v5H1V9.5Zm3.5 4v3h2v-3h-2Zm15 0h-2v3h2v-3Z"/></svg>,
  music: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20 2v13.5a3.5 3.5 0 1 1-2-3.16V6.3l-9 2v9.2a3.5 3.5 0 1 1-2-3.16V4.7L20 2Z"/></svg>,
  cafe: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3 8h14v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6V8Zm14 1h1.5a3.5 3.5 0 0 1 0 7H17v-2h1.5a1.5 1.5 0 0 0 0-3H17V9ZM2 21.5h16V23H2v-1.5ZM7 2.5c1.2 1.2 1.2 2.8 0 4l-1-1c.6-.6.6-1.4 0-2l1-1Zm4 0c1.2 1.2 1.2 2.8 0 4l-1-1c.6-.6.6-1.4 0-2l1-1Z"/></svg>,
  cemetery: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 1 7 7v11H5V9a7 7 0 0 1 7-7Zm-1 4v2.5H8.5v2H11V16h2v-5.5h2.5v-2H13V6h-2ZM3 21.5h18V23H3v-1.5Z"/></svg>,
  building: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 5h20v18h-7v-5h-6v5H2V5Zm3 3v2.5h2.5V8H5Zm5.75 0v2.5h2.5V8h-2.5ZM16.5 8v2.5H19V8h-2.5ZM5 13v2.5h2.5V13H5Zm11.5 0v2.5H19V13h-2.5ZM10.75 13v2.5h2.5V13h-2.5ZM1 1.5h22V4H1V1.5Z"/></svg>,
  landmark: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1a8 8 0 0 1 8 8c0 5.5-6.2 12.4-7.3 13.6a1 1 0 0 1-1.4 0C10.2 21.4 4 14.5 4 9a8 8 0 0 1 8-8Zm0 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/></svg>,
}

const TYPE_ICONS = {
  thread: <svg xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="-2 -2 18 18"><path fillRule="evenodd" clipRule="evenodd" d="M10.5 0H13c0.5523 0 1 0.447715 1 1v2.5c0 0.55228 -0.4477 1 -1 1h-0.9179l-0.8988 2.51676C11.648 7.10284 12 7.51031 12 8v2.5c0 0.5523 -0.4477 1 -1 1H8.5c-0.55228 0 -1 -0.4477 -1 -1V8.69541L5.62635 6.99209C5.58497 6.99731 5.5428 7 5.5 7H4.23131l-0.53964 2.51835c0.46059 0.08941 0.80833 0.49495 0.80833 0.98165V13c0 0.5523 -0.44772 1 -1 1H1c-0.552285 0 -1 -0.4477 -1 -1v-2.5c0 -0.55229 0.447715 -1 1 -1h1.16155l0.54508 -2.54372C2.2975 6.83091 2 6.4502 2 6V3.5c0 -0.55228 0.44772 -1 1 -1h2.5c0.55228 0 1 0.44772 1 1v2.25913l1.50743 1.3704C8.15283 7.04707 8.32092 7 8.5 7h1.09646l0.89284 -2.50006C9.94196 4.49423 9.5 4.04873 9.5 3.5V1c0 -0.552285 0.44772 -1 1 -1Z" /></svg>,
  landmark: <svg xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 24 24"><path d="M12 1.5 1.5 7v2.5h21V7L12 1.5ZM3.5 11h3v7.5h-3V11Zm5 0h3v7.5h-3V11Zm4.99 0h3v7.5h-3V11Zm5.01 0h3v7.5h-3V11ZM1.5 20h21v2.5h-21V20Z"/></svg>,
  podcast: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 48 48">
      <path fill="currentColor" fillRule="evenodd" d="M24 0.5487c12.9848 0 23.52 10.4273 23.52 23.3012v17.5028c0 2.0818 -1.3146 3.962 -3.3523 4.5346 -2.0036 0.563 -4.7785 1.2351 -7.5038 1.5393 -1.8924 0.211 -3.6091 -0.9413 -3.9324 -2.8723 -0.276 -1.6482 -0.5269 -4.1719 -0.5269 -7.9033 0 -3.7315 0.2509 -6.2552 0.5269 -7.9034 0.3233 -1.9309 2.04 -3.0833 3.9324 -2.8721 1.0752 0.1199 2.1582 0.2971 3.1984 0.5024v-2.9656c0 -8.3772 -7.0805 -15.2059 -15.8623 -15.2059S8.1377 15.0351 8.1377 23.4123v2.9656c1.0402 -0.2053 2.1232 -0.3826 3.1984 -0.5024 1.8924 -0.2112 3.6091 0.9412 3.9324 2.8721 0.276 1.6482 0.5268 4.1719 0.5268 7.9034 0 3.7314 -0.2508 6.2551 -0.5268 7.9033 -0.3233 1.931 -2.04 3.0833 -3.9324 2.8723 -2.7253 -0.3042 -5.5002 -0.9763 -7.5038 -1.5393C1.7946 45.3147 0.48 43.4345 0.48 41.3527V23.8499C0.48 10.976 11.0152 0.5487 24 0.5487Z" clipRule="evenodd"/>
    </svg>
  ),
  video: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 48 48">
      <path fill="currentColor" fillRule="evenodd" d="M19.5 37.5c5.1662 0 8.9662 -0.1722 11.5593 -0.3574 3.3014 -0.2358 5.8475 -2.7819 6.0833 -6.0833 0.1852 -2.5931 0.3574 -6.3931 0.3574 -11.5593 0 -5.1662 -0.1722 -8.9662 -0.3574 -11.55931 -0.2358 -3.30139 -2.7819 -5.8475 -6.0833 -6.08329C28.4662 1.67219 24.6662 1.5 19.5 1.5c-5.1662 0 -8.9662 0.17219 -11.55932 0.3574 -3.30138 0.2358 -5.84749 2.7819 -6.08328 6.08328C1.67219 10.5338 1.5 14.3338 1.5 19.5s0.17219 8.9662 0.3574 11.5593c0.2358 3.3014 2.7819 5.8475 6.08329 6.0833C10.5338 37.3278 14.3338 37.5 19.5 37.5Zm-6.1951 -22.6246c0.2389 -1.7315 1.7652 -2.7103 3.3907 -2.0676 1.0534 0.4166 2.4454 1.0477 4.2456 2.004 1.7074 0.9071 3.0478 1.7167 4.0802 2.3973 1.7659 1.1641 1.7659 3.4163 0 4.5805 -1.0324 0.6806 -2.3728 1.4901 -4.0802 2.3972 -1.8002 0.9564 -3.1922 1.5875 -4.2456 2.004 -1.6255 0.6428 -3.1518 -0.336 -3.3907 -2.0675 -0.1669 -1.2094 -0.3049 -2.77 -0.3049 -4.624 0 -1.8539 0.138 -3.4146 0.3049 -4.6239Zm3.6359 31.2654c-3.2146 -0.2296 -5.7132 -2.6497 -6.0599 -5.8247 2.3118 0.1063 5.1697 0.1821 8.6192 0.1821 5.2327 0 9.1041 -0.1744 11.7731 -0.3651 4.7897 -0.3421 8.5198 -4.0722 8.8619 -8.8619 0.1906 -2.6689 0.365 -6.5404 0.365 -11.773 0 -3.4495 -0.0758 -6.3074 -0.182 -8.6193 3.1749 0.3468 5.595 2.8453 5.8246 6.06 0.1852 2.5931 0.3574 6.3931 0.3574 11.5593 0 5.1662 -0.1722 8.9661 -0.3574 11.5593 -0.2358 3.3014 -2.7819 5.8475 -6.0833 6.0833 -2.5931 0.1852 -6.3931 0.3574 -11.5593 0.3574 -5.1662 0 -8.9662 -0.1722 -11.5593 -0.3574Z" clipRule="evenodd"/>
    </svg>
  ),
  movie: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 48 48">
      <path fill="currentColor" fillRule="evenodd" d="M39.8643 45.9561C36.5927 46.2219 31.4014 46.5 24 46.5c-7.4014 0 -12.5927 -0.2781 -15.8643 -0.5439 -3.28785 -0.2671 -5.82468 -2.8039 -6.09181 -6.0918C1.77808 36.5927 1.5 31.4014 1.5 24c0 -7.4014 0.27807 -12.5927 0.54389 -15.8643 0.26713 -3.28785 2.80396 -5.82467 6.09181 -6.0918C11.4073 1.77808 16.5986 1.5 24 1.5c7.4014 0 12.5927 0.27808 15.8643 0.54389 3.2878 0.26713 5.8247 2.80396 6.0918 6.09181 0.2658 3.2716 0.5439 8.4629 0.5439 15.8643 0 7.4014 -0.2781 12.5927 -0.5439 15.8643 -0.2671 3.2879 -2.804 5.8247 -6.0918 6.0918ZM24 22c-2.9807 0 -5.1316 -0.0757 -6.5549 -0.1535 -1.9632 -0.1074 -3.6092 -1.5667 -3.7844 -3.6153 -0.088 -1.03 -0.1607 -2.4266 -0.1607 -4.2312 0 -1.8046 0.0727 -3.2012 0.1608 -4.23125 0.1751 -2.0486 1.8211 -3.50789 3.7843 -3.61521C18.8684 6.07574 21.0193 6 24 6s5.1316 0.07574 6.5549 0.15355c1.9632 0.10731 3.6092 1.5666 3.7843 3.6152C34.4273 10.7988 34.5 12.1954 34.5 14c0 1.8046 -0.0727 3.2012 -0.1608 4.2313 -0.1751 2.0486 -1.8211 3.5078 -3.7843 3.6152C29.1316 21.9243 26.9807 22 24 22Zm0 20c-2.9807 0 -5.1316 -0.0757 -6.5549 -0.1535 -1.9632 -0.1074 -3.6092 -1.5667 -3.7844 -3.6153 -0.088 -1.03 -0.1607 -2.4266 -0.1607 -4.2312 0 -1.8046 0.0727 -3.2012 0.1608 -4.2312 0.1751 -2.0486 1.8211 -3.5079 3.7843 -3.6153C18.8684 26.0757 21.0193 26 24 26s5.1316 0.0757 6.5549 0.1535c1.9632 0.1074 3.6092 1.5667 3.7843 3.6153 0.0881 1.03 0.1608 2.4266 0.1608 4.2312 0 1.8046 -0.0727 3.2012 -0.1608 4.2313 -0.1751 2.0486 -1.8211 3.5078 -3.7843 3.6152C29.1316 41.9243 26.9807 42 24 42Zm17 -24.5c0.8284 0 1.5 -0.6716 1.5 -1.5s-0.6716 -1.5 -1.5 -1.5h-2c-0.8284 0 -1.5 0.6716 -1.5 1.5s0.6716 1.5 1.5 1.5h2Zm1.5 6.5c0 0.8284 -0.6716 1.5 -1.5 1.5h-2c-0.8284 0 -1.5 -0.6716 -1.5 -1.5s0.6716 -1.5 1.5 -1.5h2c0.8284 0 1.5 0.6716 1.5 1.5ZM41 33.5c0.8284 0 1.5 -0.6716 1.5 -1.5s-0.6716 -1.5 -1.5 -1.5h-2c-0.8284 0 -1.5 0.6716 -1.5 1.5s0.6716 1.5 1.5 1.5h2Zm1.5 6.5c0 0.8284 -0.6716 1.5 -1.5 1.5h-2c-0.8284 0 -1.5 -0.6716 -1.5 -1.5s0.6716 -1.5 1.5 -1.5h2c0.8284 0 1.5 0.6716 1.5 1.5ZM41 9.5c0.8284 0 1.5 -0.67157 1.5 -1.5s-0.6716 -1.5 -1.5 -1.5h-2c-0.8284 0 -1.5 0.67157 -1.5 1.5s0.6716 1.5 1.5 1.5h2ZM5.5 16c0 0.8284 0.67157 1.5 1.5 1.5h2c0.82843 0 1.5 -0.6716 1.5 -1.5s-0.67157 -1.5 -1.5 -1.5H7c-0.82843 0 -1.5 0.6716 -1.5 1.5ZM7 25.5c-0.82843 0 -1.5 -0.6716 -1.5 -1.5s0.67157 -1.5 1.5 -1.5h2c0.82843 0 1.5 0.6716 1.5 1.5s-0.67157 1.5 -1.5 1.5H7ZM5.5 32c0 0.8284 0.67157 1.5 1.5 1.5h2c0.82843 0 1.5 -0.6716 1.5 -1.5s-0.67157 -1.5 -1.5 -1.5H7c-0.82843 0 -1.5 0.6716 -1.5 1.5ZM7 41.5c-0.82843 0 -1.5 -0.6716 -1.5 -1.5s0.67157 -1.5 1.5 -1.5h2c0.82843 0 1.5 0.6716 1.5 1.5s-0.67157 1.5 -1.5 1.5H7ZM5.5 8c0 0.82843 0.67157 1.5 1.5 1.5h2c0.82843 0 1.5 -0.67157 1.5 -1.5S9.82843 6.5 9 6.5H7c-0.82843 0 -1.5 0.67157 -1.5 1.5Z" clipRule="evenodd"/>
    </svg>
  ),
  tv: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 300 300">
      <path fill="currentColor" d="M281.25 62.5H187.5a3.125 3.125 0 0 1 -2.875 -1.875 3.25 3.25 0 0 1 0.625 -3.5000000000000004l35.875 -35.75a12.5 12.5 0 1 0 -17.5 -17.75l-45.125 45.25a3.125 3.125 0 0 1 -4.5 0L108.87500000000001 3.6249999999999996a12.5 12.5 0 1 0 -17.75 17.75l35.875 35.75a3.25 3.25 0 0 1 0.625 3.5000000000000004A3.125 3.125 0 0 1 125 62.5H18.75A18.75 18.75 0 0 0 0 81.25v175A18.75 18.75 0 0 0 18.75 275h8.625a3.6249999999999996 3.6249999999999996 0 0 1 2.25 0.8750000000000001l18.5 18.625a19 19 0 0 0 13.25 5.5h177.25a19 19 0 0 0 13.25 -5.5l18.5 -18.625a3.6249999999999996 3.6249999999999996 0 0 1 2.25 -0.8750000000000001h8.625a18.75 18.75 0 0 0 18.75 -18.75v-175A18.75 18.75 0 0 0 281.25 62.5ZM200 93.75a12.5 12.5 0 0 1 12.5 12.5v125a12.5 12.5 0 0 1 -12.5 12.5H43.75a12.5 12.5 0 0 1 -12.5 -12.5v-125a12.5 12.5 0 0 1 12.5 -12.5Zm34.375 128.125a9.5 9.5 0 0 1 9.375 -9.375h25a9.375 9.375 0 0 1 0 18.75h-25a9.5 9.5 0 0 1 -9.375 -9.375Zm34.375 -28.125h-25a9.375 9.375 0 0 1 0 -18.75h25a9.375 9.375 0 0 1 0 18.75Zm-31.25 -75a18.75 18.75 0 1 1 18.75 18.75A18.75 18.75 0 0 1 237.5 118.75Z"/>
    </svg>
  ),
  music: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox={MUSIC_GLYPH_VIEWBOX}>
      <path fill="currentColor" fillRule="evenodd" d={MUSIC_GLYPH_PATH} clipRule="evenodd"/>
    </svg>
  ),
  book: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 48 48">
      <path fill="currentColor" fillRule="evenodd" d="M6.35236 3.57823c-2.68852 -0.13189 -5.00134 1.81199 -5.27719 4.51505C0.799341 10.7962 0.5 15.1843 0.5 21.5c0 6.3156 0.299341 10.7038 0.57517 13.4067 0.27952 2.7389 2.59519 4.5436 5.13019 4.668 6.79884 0.3335 11.22094 1.7771 16.18724 4.2853 0.0356 0.0179 0.0714 0.0353 0.1074 0.052l0 -36.34179c-4.8252 -2.30208 -9.4516 -3.6635 -16.14764 -3.99198ZM16.1725 16.2616c0.765 0.374 1.6914 0.2803 2.1418 -0.5387 0.4188 -0.7615 0.0784 -1.69 -0.665 -2.0764 -0.272 -0.1413 -1.2434 -0.6173 -2.8407 -1.0859C12.9827 12.025 10.3403 11.5 7 11.5c-0.82843 0 -1.5 0.6716 -1.5 1.5s0.67157 1.5 1.5 1.5c3.0234 0 5.381 0.475 6.9642 0.9394 1.1877 0.3484 1.9402 0.6911 2.2083 0.8222Zm0 9c0.765 0.374 1.6914 0.2803 2.1418 -0.5387 0.419 -0.7619 0.0792 -1.6896 -0.665 -2.0764 -0.8987 -0.467 -1.872 -0.8017 -2.8407 -1.0859C12.9827 21.025 10.3403 20.5 7 20.5c-0.82843 0 -1.5 0.6716 -1.5 1.5s0.67157 1.5 1.5 1.5c3.0234 0 5.381 0.475 6.9642 0.9394 1.1877 0.3484 1.9402 0.6911 2.2083 0.8222Zm0 9c0.765 0.374 1.6914 0.2803 2.1418 -0.5387 0.4191 -0.7619 0.0789 -1.6897 -0.665 -2.0764 -0.8987 -0.467 -1.872 -0.8017 -2.8407 -1.0859C12.9827 30.025 10.3403 29.5 7 29.5c-0.82843 0 -1.5 0.6716 -1.5 1.5s0.67157 1.5 1.5 1.5c3.0234 0 5.381 0.475 6.9642 0.9394 1.1877 0.3484 1.9402 0.6911 2.2083 0.8222Zm9.4349 9.5984c-0.0356 0.0179 -0.0714 0.0353 -0.1074 0.052l0 -36.34179c4.8252 -2.30208 9.4516 -3.6635 16.1476 -3.99198 2.6886 -0.13189 5.0014 1.81199 5.2772 4.51505C47.2007 10.7962 47.5 15.1843 47.5 21.5c0 6.3156 -0.2993 10.7038 -0.5752 13.4067 -0.2795 2.7389 -2.5952 4.5436 -5.1302 4.668 -6.7988 0.3335 -11.2209 1.7771 -16.1872 4.2853Zm7.584 -31.2994c-1.5973 0.4686 -2.5687 0.9446 -2.8407 1.0859 -0.7434 0.3864 -1.0838 1.3149 -0.665 2.0764 0.4046 0.7357 1.3203 0.967 2.0484 0.5856 0.1226 -0.0637 0.9161 -0.4627 2.3017 -0.8691C35.619 14.975 37.9766 14.5 41 14.5c0.8284 0 1.5 -0.6716 1.5 -1.5s-0.6716 -1.5 -1.5 -1.5c-3.3403 0 -5.9827 0.525 -7.8086 1.0606Zm0 9c-1.5973 0.4686 -2.5687 0.9446 -2.8407 1.0859 -0.7428 0.3887 -1.0849 1.3129 -0.665 2.0764 0.4504 0.819 1.3768 0.9127 2.1418 0.5387 0.2681 -0.1311 1.0206 -0.4738 2.2083 -0.8222C35.619 23.975 37.9766 23.5 41 23.5c0.8284 0 1.5 -0.6716 1.5 -1.5s-0.6716 -1.5 -1.5 -1.5c-3.3403 0 -5.9827 0.525 -7.8086 1.0606Zm5.7974 9.4665c0.101 0.8222 -0.4837 1.5707 -1.3059 1.6717 -1.9732 0.2424 -3.4944 0.6633 -4.5074 1.0155 -0.7597 0.2641 -1.2332 0.4894 -1.3954 0.5707 -0.7483 0.3752 -1.6656 0.2174 -2.0944 -0.5622 -0.4124 -0.7497 -0.0928 -1.6737 0.6433 -2.065 0.5948 -0.3127 1.2279 -0.5569 1.8614 -0.7772 1.1923 -0.4145 2.9211 -0.8885 5.1267 -1.1594 0.8223 -0.1011 1.5707 0.4836 1.6717 1.3059Z" clipRule="evenodd"/>
    </svg>
  ),
  words: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 48 48">
      <path fill="currentColor" fillRule="evenodd" d="M0.5 24C0.5 11.0213 11.0213 0.5 24 0.5S47.5 11.0213 47.5 24 36.9787 47.5 24 47.5c-4.2754 0 -8.2855 -1.1422 -11.7402 -3.1383 -2.61565 0.966 -5.58424 1.9153 -8.50237 2.5914 -1.65828 0.3842 -3.142885 -1.0357 -2.810348 -2.7125 0.605368 -3.0525 1.543198 -6.114 2.543168 -8.7605C1.58577 32.0848 0.5 28.1685 0.5 24Zm35 -4.5c0 -0.4242 -0.0124 -0.7846 -0.0314 -1.0877 -0.0655 -1.0481 -0.8988 -1.7412 -1.8858 -1.7837C32.2121 16.5694 29.445 16.5 24 16.5c-5.4449 0 -8.2121 0.0694 -9.5828 0.1286 -0.987 0.0425 -1.8203 0.7356 -1.8858 1.7837 -0.019 0.3031 -0.0314 0.6635 -0.0314 1.0877 0 0.4242 0.0124 0.7846 0.0314 1.0877 0.0655 1.0481 0.8988 1.7412 1.8858 1.7837 1.3707 0.0592 4.1378 0.1286 9.5828 0.1286 5.4635 0 8.2313 -0.0727 9.5975 -0.1343 0.9797 -0.0443 1.805 -0.7322 1.8707 -1.7724 0.0192 -0.3038 0.0318 -0.6659 0.0318 -1.0933Zm-8 11c0 -0.4015 -0.0071 -0.7446 -0.0181 -1.0351 -0.0396 -1.0464 -0.8239 -1.8116 -1.8552 -1.8646C24.6316 27.5492 22.9174 27.5 20 27.5c-2.9174 0 -4.6316 0.0492 -5.6267 0.1003 -1.0313 0.053 -1.8156 0.8182 -1.8552 1.8646 -0.011 0.2905 -0.0181 0.6336 -0.0181 1.0351 0 0.4015 0.0071 0.7446 0.0181 1.0351 0.0396 1.0464 0.8239 1.8116 1.8552 1.8646 0.9951 0.0511 2.7093 0.1003 5.6267 0.1003 2.934 0 4.6515 -0.0517 5.6445 -0.1052 1.0229 -0.0551 1.7972 -0.8148 1.837 -1.8515 0.0112 -0.2917 0.0185 -0.6375 0.0185 -1.0433Z" clipRule="evenodd"/>
    </svg>
  ),
  audiotour: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 48 48">
      <path fill="currentColor" fillRule="evenodd" d="M24 0.5c-3.5899 0 -6.5 2.91015 -6.5 6.5 0 3.5899 2.9101 6.5 6.5 6.5s6.5 -2.9101 6.5 -6.5c0 -3.58985 -2.9101 -6.5 -6.5 -6.5Zm-4.195 14c-1.2347 0 -2.5089 0.1549 -3.6945 0.6528 -5.0552 2.1229 -8.35652 6.2607 -9.34835 12.0863 -0.26298 1.5447 0.7559 2.9384 2.19429 3.3699l1.02594 0.3078c1.29602 0.3888 2.59182 -0.4447 2.91252 -1.7074 0.4933 -1.9418 1.1152 -3.2162 2.0113 -4.2675 0.7462 -0.8755 1.7001 -1.6178 2.9868 -2.4609l-0.046 0.4363c-0.7636 7.2491 -1.462 13.8783 -6.7044 18.7633 -1.27205 1.1853 -1.28457 3.4172 0.3108 4.3744l0.5362 0.3217c1.23 0.738 2.8029 0.8719 4.0579 0.0112 2.2011 -1.5095 5.7871 -4.7685 7.2875 -10.6356 1.6441 0.9767 2.9192 2.4462 3.8972 4.029 1.0852 1.7561 1.7873 3.6237 2.2149 5.038 0.4349 1.4382 2.0063 2.3685 3.4807 1.8362l0.6303 -0.2276c1.7574 -0.6345 2.987 -2.3294 2.6856 -4.2543 -0.5784 -3.6941 -2.4751 -10.2662 -8.7122 -14.4234l0.3734 -3.3605c1.3185 0.8872 2.594 1.5664 4.0833 1.9894 1.7481 0.4965 3.7543 0.63 6.4267 0.3795 1.5102 -0.1416 2.6491 -1.3674 2.7967 -2.8438l0.1012 -1.011c0.1298 -1.299 -0.8645 -2.4054 -2.1337 -2.5075 -3.4787 -0.2798 -5.8518 -1.033 -8.2508 -3.0846 -1.8541 -1.5856 -4.1367 -2.8117 -6.6752 -2.8117H19.805Z" clipRule="evenodd"/>
    </svg>
  ),
  // Fork & spoon (Streamline). Drawn on a 24-unit grid rather than the 48 the
  // other glyphs use — the viewBox handles the difference.
  events: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <path fill="currentColor" fillRule="evenodd" d="M7.5 0.75a1.5 1.5 0 0 1 1.5 1.5V3h6v-0.75a1.5 1.5 0 0 1 3 0V3h1.25A3.75 3.75 0 0 1 23 6.75v13.5A3.75 3.75 0 0 1 19.25 24H4.75A3.75 3.75 0 0 1 1 20.25V6.75A3.75 3.75 0 0 1 4.75 3H6v-0.75a1.5 1.5 0 0 1 1.5 -1.5ZM4 10v10.25c0 0.414 0.336 0.75 0.75 0.75h14.5a0.75 0.75 0 0 0 0.75 -0.75V10H4Zm3 3.25A1.25 1.25 0 0 1 8.25 12h1.5A1.25 1.25 0 0 1 11 13.25v1.5A1.25 1.25 0 0 1 9.75 16h-1.5A1.25 1.25 0 0 1 7 14.75v-1.5Z" clipRule="evenodd"/>
    </svg>
  ),
  food: (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <path fill="currentColor" fillRule="evenodd" d="M1.3457142857142856 0.04114285714285714a1.2857142857142856 1.2857142857142856 0 0 1 1.2857142857142856 1.2857142857142856v4.285714285714286a3 3 0 0 0 1.7142857142857142 2.710285714285714V1.3268571428571427a1.2857142857142856 1.2857142857142856 0 1 1 2.571428571428571 0v6.996a3 3 0 0 0 1.7142857142857142 -2.710285714285714v-4.285714285714286a1.2857142857142856 1.2857142857142856 0 1 1 2.571428571428571 0v4.285714285714286a5.571428571428571 5.571428571428571 0 0 1 -3.8571428571428568 5.300571428571429V22.285714285714285a1.7142857142857142 1.7142857142857142 0 0 1 -3.4285714285714284 0V10.914857142857143a5.571428571428571 5.571428571428571 0 0 1 -3.8571428571428568 -5.302285714285714v-4.285714285714286a1.2857142857142856 1.2857142857142856 0 0 1 1.2857142857142856 -1.2857142857142856Zm17.228571428571428 0c-3.0377142857142854 0 -5.041714285714285 2.9605714285714284 -5.041714285714285 5.981142857142856 0 2.4068571428571426 1.272 4.776 3.3257142857142856 5.64V22.285714285714285a1.7142857142857142 1.7142857142857142 0 1 0 3.4285714285714284 0V11.660571428571426c2.057142857142857 -0.8622857142857142 3.3291428571428567 -3.2314285714285713 3.3291428571428567 -5.64 0 -3.0188571428571427 -2.0057142857142853 -5.979428571428571 -5.041714285714285 -5.979428571428571Z" clipRule="evenodd"/>
    </svg>
  ),
}

const LS_CURRENCY_BASE = 'lc_currency_base'

function currencyDisplayName(code) {
  try { return new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) }
  catch { return code }
}

// A near-non-interactive "currency cheat sheet": common banknotes of a chosen
// base currency shown in the city's local currency. The only control is the
// base picker (default USD, remembered across cities). Rates are USD-based, so
// any base→local conversion is a cross-rate: amount × rate[local] / rate[base].
// Renders nothing until rates load or when the country isn't mapped, so it
// degrades quietly rather than showing a broken card.
function CurrencyCheatSheet({ city }) {
  const localCode = currencyForCountry(city.country)
  const [rates, setRates] = useState(null)
  const [base, setBase] = useState(() => {
    try { return localStorage.getItem(LS_CURRENCY_BASE) || 'USD' } catch { return 'USD' }
  })
  useEffect(() => {
    let alive = true
    fetchUsdRates().then(r => { if (alive) setRates(r) })
    return () => { alive = false }
  }, [])

  if (!localCode) return null
  // Base options exclude the city's own currency; fall back to USD (or the first
  // option) when the remembered base isn't valid here.
  const options = BASE_CURRENCIES.filter(c => c !== localCode)
  const effBase = options.includes(base) ? base : (options.includes('USD') ? 'USD' : options[0])
  const localRate = rates?.rates?.[localCode]
  const baseRate = rates?.rates?.[effBase]
  if (!localRate || !baseRate) return null

  const factor = localRate / baseRate
  const notes = BASE_NOTES[effBase] || BASE_NOTES.USD
  const fmtLocal = new Intl.NumberFormat('en', { style: 'currency', currency: localCode })
  const fmtBase = new Intl.NumberFormat('en', { style: 'currency', currency: effBase, maximumFractionDigits: 0 })
  const changeBase = e => {
    setBase(e.target.value)
    try { localStorage.setItem(LS_CURRENCY_BASE, e.target.value) } catch { /* private mode */ }
  }

  return (
    <div className="currency-cheatsheet">
      <div className="currency-cheatsheet__head">
        <div>
          <div className="currency-cheatsheet__title">Currency cheat sheet</div>
          <div className="currency-cheatsheet__sub">Roughly what {BASE_LABEL[effBase]} are worth in {city.name} today</div>
        </div>
        <div className="currency-cheatsheet__base">
          <select className="currency-cheatsheet__select" value={effBase} onChange={changeBase} aria-label="Compare from currency">
            {options.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <svg className="currency-cheatsheet__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </div>
      </div>
      <div className="currency-cheatsheet__grid" style={{ gridTemplateRows: `repeat(${Math.ceil(notes.length / 2)}, auto)` }}>
        {notes.map(n => (
          <div className="currency-cheatsheet__row" key={n}>
            <span className="currency-cheatsheet__usd">{fmtBase.format(n)}</span>
            <span className="currency-cheatsheet__local">{fmtLocal.format(n * factor)}</span>
          </div>
        ))}
      </div>
      <div className="currency-cheatsheet__note">
        {effBase} → {currencyDisplayName(localCode)} ({localCode}) · approximate{rates.date ? ` · ${rates.date}` : ''}
      </div>
    </div>
  )
}

// Google Maps searched for the dish itself, not a restaurant we picked. Google's
// data is always current and ours would rot, so the one part of this that goes
// stale is the part we don't own. Nothing is stored: the query is built here
// from the dish and city names.
function mapsSearchUrl(dish, city) {
  // The dish is quoted to push Maps toward places that actually mention it,
  // rather than any Portuguese restaurant nearby. Maps treats quotes loosely —
  // it is a place search, not a web search — so this is a nudge, not a filter.
  const q = [dish && `"${dish}"`, city].filter(Boolean).join(' ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

// A dish, read in place. There is no detail view to open: the description is
// the whole point, so it sits on the row rather than behind a click.
// A small speaker button that plays a word's short pronunciation clip.
// One clip plays at a time across the page: starting another stops the first
// (and turns its button back into a speaker).
let activeClip = null // { audio, stop }

function WordAudioButton({ url, label }) {
  const [playing, setPlaying] = useState(false)
  const audioRef = useRef(null)
  const stop = useCallback(() => {
    const a = audioRef.current
    if (a) { a.pause(); a.currentTime = 0 }
    setPlaying(false)
    if (activeClip?.audio === a) activeClip = null
  }, [])
  useEffect(() => () => { if (activeClip?.audio === audioRef.current) stop() }, [stop])
  const toggle = (e) => {
    e.stopPropagation()
    if (playing) { stop(); return }
    if (activeClip) activeClip.stop()
    try {
      const a = audioRef.current || (audioRef.current = new Audio(url))
      a.onended = () => { setPlaying(false); if (activeClip?.audio === a) activeClip = null }
      a.currentTime = 0
      activeClip = { audio: a, stop }
      setPlaying(true)
      a.play().catch(() => { setPlaying(false); activeClip = null })
    } catch { setPlaying(false) }
  }
  return (
    <button type="button" className={'word-row__audio' + (playing ? ' word-row__audio--playing' : '')} onClick={toggle}
      aria-label={playing ? `Stop ${label}` : `Play pronunciation of ${label}`}>
      {playing ? (
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.4" fill="currentColor"/></svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M13 4.5a1 1 0 0 0-1.62-.78L6.9 7.5H4a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2.9l4.48 3.78A1 1 0 0 0 13 19.5v-15z"/>
          <path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>
        </svg>
      )}
    </button>
  )
}

// Section icons for the Words phrasebook, keyed by category ('advice' is the
// overall-advice block). Rendered above each title and tinted via CSS
// (fill: currentColor -> the reddish title color).
const WORD_ICONS = {
  advice: (
    <svg className="words__cat-icon" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M7 14c3.866 0 7 -3.134 7 -7 0 -3.86599 -3.134 -7 -7 -7 -3.86599 0 -7 3.13401 -7 7 0 3.866 3.13401 7 7 7ZM5.5 9.375c-0.34518 0 -0.625 0.27982 -0.625 0.625 0 0.3452 0.27982 0.625 0.625 0.625h3c0.34518 0 0.625 -0.2798 0.625 -0.625 0 -0.34518 -0.27982 -0.625 -0.625 -0.625h-0.875V6.5c0 -0.34518 -0.27982 -0.625 -0.625 -0.625H6c-0.34518 0 -0.625 0.27982 -0.625 0.625s0.27982 0.625 0.625 0.625h0.375v2.25H5.5ZM8 4c0 0.55228 -0.44772 1 -1 1s-1 -0.44772 -1 -1 0.44772 -1 1 -1 1 0.44772 1 1Z" /></svg>
  ),
  basics: (
    <svg className="words__cat-icon" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M3.5 0C1.567 0 0 1.567 0 3.5v7C0 12.433 1.567 14 3.5 14h7c1.933 0 3.5 -1.567 3.5 -3.5v-7C14 1.567 12.433 0 10.5 0h-7Zm7.0028 5.21852c0.2587 -0.32345 0.2063 -0.79541 -0.1172 -1.05417 -0.3234 -0.25876 -0.79538 -0.20632 -1.05414 0.11713L5.78557 8.71384 4.36711 7.65c-0.33137 -0.24853 -0.80147 -0.18137 -1.05 0.15 -0.24852 0.33137 -0.18137 0.80147 0.15 1.05l2 1.5c0.32408 0.2431 0.7826 0.1848 1.03566 -0.1315l4.00003 -4.99998Z" /></svg>
  ),
  'coming-going': (
    <svg className="words__cat-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M14.6254125 5.55873125c2.51446875 4.2322 -0.49548125 9.59931875 -5.41790625 9.6608125 -2.3322125 0.0291375 -4.4953125 -1.21378125 -5.64458125 -3.2433625L0.5885625 6.8246375c-0.42030625 -0.7902375 0.17245 -1.739125 1.06696875 -1.70800625 0.38610625 0.01343125 0.740325 0.217775 0.94525 0.54529375l1.34874375 2.33414375c0.22376875 0.38766875 0.7832875 0.38773125 1.0071375 0.0001125 0.1038875 -0.17989375 0.1039125 -0.40155 0.0000625 -0.58146875L2.10371875 2.47318125c-0.42030625 -0.79023125 0.17245625 -1.739125 1.06696875 -1.708 0.3861125 0.01343125 0.74033125 0.21776875 0.94525 0.5452875l2.85664375 4.94153125c0.2135625 0.39328125 0.77278125 0.4079 1.00659375 0.02630625 0.11425 -0.18645625 0.1142 -0.42125 -0.00011875 -0.6076625L5.79896875 1.891825c-0.437975 -0.78058125 0.13329375 -1.7425625 1.02828125 -1.73156875 0.40514375 0.004975 0.77848125 0.2205 0.9853875 0.56885625l2.93875625 5.0955875c-0.64981875 0.65488125 -1.01535625 1.53948125 -1.01736875 2.46204375 -0.002175 0.75508125 0.24284375 1.490125 0.697625 2.0928875 0.26315625 0.36198125 0.8194875 0.3033375 1.00139375 -0.10555 0.0870875 -0.1957625 0.0594375 -0.4235625 -0.07195 -0.59280625 -0.77373125 -1.03305625 -0.558125 -2.49859375 0.48034375 -3.26504375 0.23760625 -0.17581875 0.30545625 -0.50194375 0.15769375 -0.75794375L11.1663375 4.21725c-0.43796875 -0.78058125 0.1333 -1.7425625 1.0282875 -1.73156875 0.40514375 0.004975 0.778475 0.2205 0.9853875 0.56885625l1.4454 2.50419375Zm-2.13430625 -4.1421625c0.8228 0.2168125 1.5243125 0.75446875 1.94754375 1.49263125l0.02398125 0.04141875c0.2237625 0.387675 0.78328125 0.3877375 1.00713125 0.00011875 0.10389375 -0.1799 0.10391875 -0.40155625 0.00006875 -0.581475l-0.02398125 -0.04141875c-0.5771375 -1.00628125 -1.5335875 -1.73919375 -2.65534375 -2.03475 -0.433275 -0.11205625 -0.825375 0.2869375 -0.7057875 0.7181875 0.0546875 0.19720625 0.20903125 0.3511375 0.4063875 0.4052875ZM4.47129375 14.80665625c-0.75331875 -0.59450625 -1.38600625 -1.3275875 -1.863975 -2.1597375 -0.2237625 -0.38766875 -0.78328125 -0.3877375 -1.00713125 -0.0001125 -0.10389375 0.17989375 -0.10391875 0.40155 -0.00006875 0.58146875 0.55174375 0.95983125 1.28185 1.80536875 2.15101875 2.4911125 0.3547 0.2728875 0.8718 0.059475 0.93078125 -0.38415 0.02670625 -0.2008625 -0.0531 -0.40113125 -0.210625 -0.52858125Z" /></svg>
  ),
  language: (
    <svg className="words__cat-icon" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M24 1.5c-7.415 0 -12.608 0.228 -15.873 0.446 -3.255 0.217 -5.866 2.657 -6.163 5.958 -0.244 2.712 -0.476 6.748 -0.476 12.288s0.232 9.576 0.476 12.288c0.297 3.301 2.908 5.741 6.163 5.958 1.505 0.1 3.42 0.203 5.772 0.284v4.197c0 3.022 3.57 4.623 5.827 2.614l7.486 -6.664c5.73 -0.054 9.89 -0.246 12.662 -0.431 3.255 -0.217 5.866 -2.657 6.163 -5.958 0.244 -2.712 0.476 -6.748 0.476 -12.288s-0.232 -9.576 -0.476 -12.288c-0.297 -3.301 -2.908 -5.741 -6.163 -5.958C36.609 1.728 31.416 1.5 24 1.5Zm-0.764 25.833a2.583 2.583 0 1 0 0 5.167 2.583 2.583 0 0 0 0 -5.167Zm-5.12 -15.135c0.27 -1.073 1.143 -2.248 2.579 -3.177 1.416 -0.918 3.274 -1.521 5.3 -1.521 2.461 0 4.073 0.865 5.089 2.035 1.046 1.206 1.577 2.874 1.577 4.632 0 1.786 -0.641 3.022 -1.767 4.115 -1.203 1.168 -2.925 2.143 -5.106 3.313a1.5 1.5 0 0 0 -0.79 1.322v0.416a1 1 0 0 1 -1 1h-2.122a1 1 0 0 1 -1 -1.001l0.005 -3.02c0 -0.676 0.516 -1.491 1.813 -2.459 0.98 -0.73 2.116 -1.341 3.176 -1.912 0.29 -0.156 0.576 -0.31 0.85 -0.462a1.5 1.5 0 0 0 -1.403 -2.65c-1.316 0.666 -2.967 1.629 -3.92 2.195 -0.477 0.283 -0.796 0.4 -1.046 0.414 -0.905 0.049 -1.528 -0.307 -1.9 -0.82 -0.388 -0.534 -0.595 -1.379 -0.335 -2.42Z" /></svg>
  ),
  'apology-passage': (
    <svg className="words__cat-icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M0 8a8 8 0 1 1 16 0 8 8 0 1 1 -16 0zm5.5 4c0 0.275 0.225 0.5 0.5 0.5h4c0.275 0 0.5 -0.225 0.5 -0.5s-0.225 -0.5 -0.5 -0.5H6c-0.275 0 -0.5 0.225 -0.5 0.5zm-0.5 -2.75a2.25 2.25 0 1 0 0 -4.5 2.25 2.25 0 1 0 0 4.5zm8.25 -2.25a2.25 2.25 0 1 0 -4.5 0 2.25 2.25 0 1 0 4.5 0zm-9 0a0.75 0.75 0 1 1 1.5 0 0.75 0.75 0 1 1 -1.5 0zm6 0a0.75 0.75 0 1 1 1.5 0 0.75 0.75 0 1 1 -1.5 0z" /></svg>
  ),
  numbers: (
    <svg className="words__cat-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.5 20c-0.4 0 -0.75 -0.15 -1.05 -0.45 -0.3 -0.3 -0.45 -0.65 -0.45 -1.05V5.5c0 -0.4 0.15 -0.75 0.45 -1.05C2.75 4.15 3.1 4 3.5 4h17c0.4 0 0.75 0.15 1.05 0.45 0.3 0.3 0.45 0.65 0.45 1.05v13c0 0.4 -0.15 0.75 -0.45 1.05 -0.3 0.3 -0.65 0.45 -1.05 0.45H3.5Zm2.675 -4.85h1.05V8.85h-0.8L4.6 10.075l0.525 0.825 1.05 -0.7v4.95Zm3.325 0h4.075v-0.95H10.85v-0.05c0.23335 -0.2 0.4875 -0.42085 0.7625 -0.6625 0.275 -0.24165 0.52085 -0.47085 0.7375 -0.6875 0.35 -0.33335 0.625 -0.65415 0.825 -0.9625 0.2 -0.30835 0.3 -0.67915 0.3 -1.1125 0 -0.53335 -0.18335 -0.97915 -0.55 -1.3375 -0.36665 -0.35835 -0.84165 -0.5375 -1.425 -0.5375 -0.5 0 -0.92085 0.11665 -1.2625 0.35 -0.34165 0.23335 -0.59585 0.54165 -0.7625 0.925l0.95 0.45c0.08335 -0.18335 0.225 -0.34165 0.425 -0.475 0.2 -0.13335 0.41665 -0.2 0.65 -0.2 0.3 0 0.53335 0.08335 0.7 0.25 0.16665 0.16665 0.25 0.36665 0.25 0.6 0 0.33335 -0.08335 0.6125 -0.25 0.8375 -0.16665 0.225 -0.39165 0.4625 -0.675 0.7125 -0.38335 0.35 -0.72085 0.65835 -1.0125 0.925 -0.29165 0.26665 -0.62915 0.58335 -1.0125 0.95v0.975Zm7.85 0c0.6 0 1.09585 -0.14585 1.4875 -0.4375 0.39165 -0.29165 0.5875 -0.74585 0.5875 -1.3625 0 -0.41665 -0.10835 -0.75835 -0.325 -1.025 -0.21665 -0.26665 -0.5 -0.41665 -0.85 -0.45v-0.025c0.31665 -0.1 0.55415 -0.2625 0.7125 -0.4875 0.15835 -0.225 0.2375 -0.52085 0.2375 -0.8875 0 -0.5 -0.17915 -0.89585 -0.5375 -1.1875 -0.35835 -0.29165 -0.80415 -0.4375 -1.3375 -0.4375 -0.36665 0 -0.71665 0.1 -1.05 0.3 -0.33335 0.2 -0.60835 0.49165 -0.825 0.875l0.85 0.45c0.13335 -0.18335 0.2875 -0.32915 0.4625 -0.4375 0.175 -0.10835 0.3625 -0.1625 0.5625 -0.1625 0.25 0 0.45415 0.07085 0.6125 0.2125 0.15835 0.14165 0.2375 0.3375 0.2375 0.5875 0 0.28335 -0.09585 0.475 -0.2875 0.575 -0.19165 0.1 -0.44585 0.15 -0.7625 0.15h-0.35v0.975h0.375c0.31665 0 0.60415 0.08335 0.8625 0.25 0.25835 0.16665 0.3875 0.40835 0.3875 0.725 0 0.3 -0.09585 0.52915 -0.2875 0.6875s-0.44585 0.2375 -0.7625 0.2375c-0.25 0 -0.49165 -0.08335 -0.725 -0.25 -0.23335 -0.16665 -0.4 -0.39165 -0.5 -0.675l-0.875 0.325c0.13335 0.45 0.37085 0.80835 0.7125 1.075 0.34165 0.26665 0.80415 0.4 1.3875 0.4Z" /></svg>
  ),
  table: (
    <svg className="words__cat-icon" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M0.785 0.024a0.75 0.75 0 0 1 0.75 0.75v2.5a1.75 1.75 0 0 0 1 1.581V0.774a0.75 0.75 0 1 1 1.5 0v4.081a1.75 1.75 0 0 0 1 -1.581v-2.5a0.75 0.75 0 1 1 1.5 0v2.5a3.25 3.25 0 0 1 -2.25 3.092V13a1 1 0 0 1 -2 0V6.367a3.25 3.25 0 0 1 -2.25 -3.093v-2.5a0.75 0.75 0 0 1 0.75 -0.75Zm10.05 0c-1.772 0 -2.941 1.727 -2.941 3.489 0 1.404 0.742 2.786 1.94 3.29V13a1 1 0 1 0 2 0V6.802c1.2 -0.503 1.942 -1.885 1.942 -3.29 0 -1.761 -1.17 -3.488 -2.941 -3.488Z" /></svg>
  ),
  'out-about': (
    <svg className="words__cat-icon" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true"><path d="M2.1778 9.02c-0.517 0.2942 -0.9466 0.7206 -1.2449 1.2351 -0.2982 0.5148 -0.4545 1.0995 -0.4529 1.6943V43.108c-0.0019 0.5806 0.1467 1.1518 0.4312 1.6577 0.2846 0.506 0.6954 0.9297 1.1924 1.2297 0.497 0.3 1.0633 0.4661 1.6436 0.482 0.5803 0.0162 1.1548 -0.1185 1.6676 -0.3906 0.0452 -0.0242 0.0893 -0.0494 0.1323 -0.0777l8.8344 -5.7801c0.1174 -0.0764 0.2136 -0.1811 0.2803 -0.3043 0.0665 -0.1232 0.1011 -0.2612 0.1009 -0.4012V1.9968c0.0003 -0.153 -0.041 -0.3032 -0.1196 -0.4344 -0.0788 -0.1313 -0.1919 -0.2385 -0.3271 -0.3101 -0.1352 -0.0717 -0.2874 -0.105 -0.4401 -0.0965 -0.1528 0.0085 -0.3004 0.0586 -0.4267 0.1449L2.1778 9.02Z" /><path d="M19.4174 1.2476c-0.1267 -0.0824 -0.2732 -0.129 -0.4241 -0.1351 -0.1509 -0.006 -0.3008 0.0287 -0.4336 0.1006 -0.1328 0.0719 -0.2438 0.1783 -0.3213 0.308 -0.0774 0.1297 -0.1185 0.2778 -0.1188 0.4289v37.5424c-0.0004 0.1401 0.0343 0.2781 0.1009 0.4012 0.0666 0.1233 0.1629 0.2279 0.2802 0.3044l10.0796 6.5538c0.1268 0.0827 0.2734 0.1296 0.4246 0.1357 0.1512 0.0061 0.3013 -0.0286 0.4344 -0.1006 0.133 -0.0721 0.244 -0.1789 0.3215 -0.3088 0.0774 -0.13 0.1184 -0.2784 0.1184 -0.4297V8.53c0.0004 -0.1402 -0.0344 -0.2785 -0.1012 -0.4019 -0.0667 -0.1234 -0.1634 -0.2281 -0.2811 -0.3047L19.4174 1.2476Z" /><path d="M45.8955 1.999c-0.4952 -0.303 -1.0611 -0.471 -1.6414 -0.4872 -0.5802 -0.0162 -1.1546 0.1199 -1.6659 0.3949 -0.0454 0.0232 -0.0892 0.0491 -0.1313 0.0776l-8.8354 5.7748c-0.1173 0.0765 -0.2137 0.1811 -0.2803 0.3044 -0.0665 0.1232 -0.1012 0.2611 -0.1009 0.4011v37.532c-0.0005 0.1531 0.0408 0.3037 0.1196 0.435 0.0788 0.1313 0.192 0.2388 0.3273 0.3104 0.1353 0.0717 0.2878 0.1049 0.4407 0.0964 0.153 -0.0087 0.3006 -0.059 0.4269 -0.1457l11.242 -7.713c0.5232 -0.2919 0.9589 -0.7184 1.2619 -1.2353 0.3029 -0.5168 0.4622 -1.1054 0.4611 -1.7046V4.961c0.0069 -0.5917 -0.1389 -1.1752 -0.4235 -1.6941 -0.2845 -0.5189 -0.6982 -0.9556 -1.2008 -1.2679Z" /></svg>
  ),
  shopping: (
    <svg className="words__cat-icon" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true"><path d="M44.8582 14.907c-0.3113 -0.3137 -0.682 -0.5623 -1.0902 -0.7319 -0.4083 -0.1693 -0.8461 -0.256 -1.288 -0.2551h-6.72v-1.6799c0 -3.1191 -1.239 -6.1102 -3.4444 -8.3157C30.1102 1.719 27.119 0.48 23.9999 0.48c-3.1189 0 -6.1101 1.239 -8.3155 3.4444C13.479 6.1299 12.24 9.121 12.24 12.2401V13.92H5.52c-0.8912 0 -1.7458 0.354 -2.3759 0.9841 -0.6301 0.6302 -0.9841 1.4848 -0.9841 2.3759v22.68c0 4.095 3.465 7.56 7.56 7.56h28.56c1.9808 0.0007 3.8832 -0.7738 5.3004 -2.1577 0.7131 -0.6804 1.2811 -1.4982 1.6695 -2.4042 0.3883 -0.9059 0.589 -1.8812 0.5901 -2.8668V17.28c0.0014 -0.4408 -0.0848 -0.8775 -0.2532 -1.2848 -0.1685 -0.4074 -0.4162 -0.7771 -0.7286 -1.0882Zm-29.2583 -2.6669c0 -2.2279 0.8851 -4.3645 2.4604 -5.9398C19.6356 4.725 21.7722 3.84 23.9999 3.84c2.2279 0 4.3645 0.885 5.9398 2.4603 1.5752 1.5753 2.4602 3.7119 2.4602 5.9398V13.92h-16.8v-1.6799ZM35.76 22.32c0 3.119 -1.239 6.1102 -3.4444 8.3157 -2.2054 2.2054 -5.1967 3.4443 -8.3157 3.4443 -3.1189 0 -6.1101 -1.2389 -8.3155 -3.4443C13.4789 28.4302 12.24 25.439 12.24 22.32v-1.6799c0 -0.4456 0.1769 -0.873 0.492 -1.188s0.7425 -0.492 1.188 -0.492c0.4454 0 0.8728 0.1769 1.1879 0.492s0.492 0.7424 0.492 1.188V22.32c0 2.2278 0.885 4.3645 2.4603 5.9398 1.5753 1.5752 3.712 2.4602 5.9397 2.4602 2.2278 0 4.3645 -0.885 5.9398 -2.4602 1.5752 -1.5753 2.4602 -3.712 2.4602 -5.9398v-1.6799c0 -0.4456 0.1771 -0.873 0.492 -1.188 0.3152 -0.3151 0.7425 -0.492 1.188 -0.492 0.4456 0 0.873 0.1769 1.188 0.492 0.315 0.315 0.4921 0.7424 0.4921 1.188V22.32Z" /></svg>
  ),
  'deep-cuts': (
    <svg className="words__cat-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M10.5859 2.00021c0.7811 -0.78094 2.0471 -0.78094 2.8282 0l2 2H18c1.1045 0.00013 2 0.89551 2 2v2.58594l2 2.00005c0.7807 0.781 0.7809 2.0471 0 2.8281l-2 2v2.5859c-0.0001 1.1044 -0.8956 1.9999 -2 2h-2.5859l-2 2c-0.781 0.7809 -2.0471 0.7807 -2.8282 0l-1.99996 -2H6c-1.10449 0 -1.99988 -0.8955 -2 -2v-2.5859l-2 -2c-0.78095 -0.7811 -0.78095 -2.0471 0 -2.8281l2 -2.00005V6.00021c0 -1.10457 0.89543 -2 2 -2h2.58594zM12 14.5002c-0.6904 0 -1.25 0.5597 -1.25 1.25 0.0001 0.6903 0.5597 1.25 1.25 1.25 0.6901 -0.0002 1.2499 -0.5599 1.25 -1.25 0 -0.6902 -0.5598 -1.2498 -1.25 -1.25m0 -6.99999c-0.5523 0 -1 0.44772 -1 1v2.99999c0.0001 0.5522 0.4478 1 1 1 0.552 -0.0002 0.9999 -0.4479 1 -1V8.50021c0 -0.55215 -0.4479 -0.99979 -1 -1" /></svg>
  ),
}

// The Words phrasebook: categories, then the overall advice in the locked order, each
// word showing local · phonetic · meaning, with optional context and a group
// note. Deep cuts get the formula subtitle and carry their meaning in context.
function WordsPanel({ city, words }) {
  const bullets = preambleBullets(city.wordsPreamble)
  const categories = groupWords(words)
  return (
    <div className="words">
      {categories.map(cat => (
        <div key={cat.key} className="words__cat">
          <div className="words__cat-aside">
            {WORD_ICONS[cat.key]}
            <div className="words__cat-title">{cat.label}</div>
          </div>
          <div className="words__cat-main">
            {cat.words.map(w => (
              <div key={w.id} className="word-row">
                <div className="word-row__text">
                  <span className="word-row__local">{w.local}</span>
                  {w.phonetic && <span className="word-row__phon">{w.phonetic}</span>}
                  {w.meaning && <span className="word-row__meaning">{capFirst(w.meaning)}</span>}
                  {SLOT_NOTE[w.slot] && <span className="word-row__ctx word-row__note">{SLOT_NOTE[w.slot]}</span>}
                  {w.context && <span className="word-row__ctx">{w.context}</span>}
                  {w.groupNote && <span className="word-row__grp">{w.groupNote}</span>}
                </div>
                {w.audioUrl && <WordAudioButton url={w.audioUrl} label={w.local} />}
              </div>
            ))}
          </div>
        </div>
      ))}
      {bullets.length > 0 && (
        <div className="words__cat">
          <div className="words__cat-aside">
            {WORD_ICONS.advice}
            <div className="words__cat-title">Overall advice</div>
          </div>
          <div className="words__cat-main">
            <ul className="words__advice">
              {bullets.map((b, i) => <li key={i}>{renderInline(b)}</li>)}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}

const LANDMARK_TYPE_LABEL = { museum: 'Museum', church: 'Church', palace: 'Palace', music: 'Music venue', cafe: 'Café', cemetery: 'Cemetery', building: 'Building', landmark: 'Landmark' }

function LandmarkBadge({ type, large }) {
  return <div className={'landmark-badge' + (large ? ' landmark-badge--large' : '')}>{LANDMARK_ICONS[type] || LANDMARK_ICONS.landmark}</div>
}

function LandmarkItem({ story, onSelect }) {
  const lm = story.landmark
  return (
    <div className="landmark-item" onClick={() => onSelect(story)}>
      {lm.photo ? <img className="landmark-item__photo" src={lm.photo.src} alt="" loading="lazy" /> : <LandmarkBadge type={lm.type} />}
      <div className="landmark-item__body">
        <div className="landmark-item__type">{lm.label || LANDMARK_TYPE_LABEL[lm.type] || 'Landmark'}</div>
        <div className="landmark-item__name">{lm.name}</div>
        <div className="landmark-item__count">{landmarkSummary(lm)}</div>
      </div>
      <svg className="overview-item__arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 18l6-6-6-6"/></svg>
    </div>
  )
}

// The landmark pop-up / mobile panel: what the place is, then its stories.
// Tapping a story opens it, with a way back to the landmark.
// Which threads a story appears in: story ID → [{ slug, title, kind, chapter }].
// The cities each thread stops in, and how many threads stop in each city.
const THREAD_CITIES = Object.fromEntries(THREADS.map(t => [t.slug, new Set(t.chapters.flatMap(c => [c.city, ...(c.points || []).map(p => p.label)]))]))
const THREAD_CITY_COUNTS = {}
Object.values(THREAD_CITIES).forEach(set => set.forEach(name => { THREAD_CITY_COUNTS[name] = (THREAD_CITY_COUNTS[name] || 0) + 1 }))

// About: Ryan's photos, shown on the map (desktop) where they were taken, and
// as a grid under the About text on phones. Oldest first, so on the map the
// newest prints sit on top where they overlap. The back of each print shows
// the caption, then place · year.
const ABOUT_PHOTOS = [
  { src: '/about/barcelona-2001.webp', alt: 'Ryan with Josh, Carrie, and Austin', lat: 41.376, lon: 2.178, tilt: -3, w: 900, h: 600,
    caption: 'With Josh, Carrie, and Austin', place: 'Barcelona, Spain', year: 2001 },
  { src: '/about/florence-2001.webp', alt: 'Ryan and two friends atop Giotto’s bell tower, with the Duomo behind them', lat: 43.7731, lon: 11.2558, tilt: 2.5, w: 900, h: 601,
    caption: 'Atop Giotto’s Tower', place: 'Florence, Italy', year: 2001 },
  { src: '/about/berlin-2002.webp', alt: 'Ryan and two friends in front of a section of the Berlin Wall', lat: 52.507, lon: 13.384, tilt: 2.5, w: 605, h: 900,
    caption: 'In front of the Berlin Wall', place: 'Berlin, Germany', year: 2002 },
  { src: '/about/brasov-2002.webp', alt: 'Ryan and two friends on a frosty, fog-covered hillside', lat: 45.61, lon: 25.57, tilt: -3, w: 900, h: 675,
    caption: 'Hiking above Brașov', place: 'Brașov, Romania', year: 2002 },
  { src: '/about/dubrovnik-2003.webp', alt: 'Ryan on the Dubrovnik city walls', lat: 42.641, lon: 18.108, tilt: 3, w: 605, h: 900,
    caption: 'On the city walls', place: 'Dubrovnik, Croatia', year: 2003 },
  { src: '/about/athens-2003.webp', alt: 'Ryan and two friends below the Parthenon, wrapped in scaffolding', lat: 37.9715, lon: 23.7257, tilt: -2.5, w: 900, h: 605,
    caption: 'At the Acropolis', place: 'Athens, Greece', year: 2003 },
  { src: '/about/sofia-2003.webp', alt: 'Ryan and four friends with big bottles of Kamenitza beer in a hostel basement', lat: 42.6977, lon: 23.3219, tilt: 3, w: 900, h: 605,
    caption: 'Hostel life', place: 'Sofia, Bulgaria', year: 2003 },
  { src: '/about/tiraspol-2007.webp', alt: 'Ryan beside a relief of Lenin', lat: 46.84, lon: 29.63, tilt: -3, w: 675, h: 900,
    caption: 'With Lenin', place: 'Tiraspol, Transnistria', year: 2007 },
  { src: '/about/cesky-krumlov-2007.webp', alt: 'Ryan above Český Krumlov', lat: 48.811, lon: 14.315, tilt: 2.5, w: 675, h: 900,
    caption: 'Above the old town', place: 'Český Krumlov, Czech Republic', year: 2007 },
  { src: '/about/train-romania-2007.webp', alt: 'Ryan leaning out of a train window', lat: 44.43, lon: 26.1, tilt: 4, w: 652, h: 870,
    caption: 'On the train', place: 'Bucharest, Romania', year: 2007 },
  { src: '/about/moscow-2007.webp', alt: 'Ryan and two friends covering their ears in front of the Tsar Cannon', lat: 55.751, lon: 37.618, tilt: -3, w: 900, h: 675,
    caption: 'Cannon at the Kremlin', place: 'Moscow, Russia', year: 2007 },
  { src: '/about/istanbul-2007.webp', alt: 'Ryan with a beer at a backgammon board', lat: 41.008, lon: 28.978, tilt: 3, w: 675, h: 900,
    caption: 'Playing backgammon', place: 'Istanbul, Turkey', year: 2007 },
  { src: '/about/pripyat-2007.webp', alt: 'Ryan on a rooftop above Pripyat, with the Chernobyl plant in the distance', lat: 51.405, lon: 30.057, tilt: -2.5, w: 900, h: 675,
    caption: 'Above abandoned Pripyat', place: 'Chernobyl, Ukraine', year: 2007 },
  { src: '/about/nemrut-2007.webp', alt: 'Ryan beside one of the colossal stone heads on Mount Nemrut', lat: 37.98, lon: 38.741, tilt: 3, w: 675, h: 900,
    caption: 'Giant heads of Mount Nemrut', place: 'Adıyaman, Turkey', year: 2007 },
  { src: '/about/krakow-2007.webp', alt: 'Ryan making a face under a liquor store sign at night', lat: 50.064, lon: 19.940, tilt: -3, w: 675, h: 900,
    caption: 'Goofing around', place: 'Kraków, Poland', year: 2007 },
  { src: '/about/lviv-2007.webp', alt: 'Friends around a table at a hostel, two of them playing chess', lat: 49.84, lon: 24.03, tilt: -2.5, w: 900, h: 675,
    caption: 'Friends at the hostel', place: 'Lviv, Ukraine', year: 2007 },
  { src: '/about/cappadocia-2007.webp', alt: 'A selfie of Ryan in front of a rock outcrop carved with cave dwellings', lat: 38.643, lon: 34.829, tilt: 3, w: 675, h: 900,
    caption: 'Exploring Cappadocia', place: 'Göreme, Turkey', year: 2007 },
  { src: '/about/aiguille-du-midi-2019.webp', alt: 'Ryan facing Mont Blanc', lat: 45.879, lon: 6.887, tilt: -3.5, w: 900, h: 675,
    caption: 'Facing Mont Blanc', place: 'Aiguille du Midi, France', year: 2019 },
  { src: '/about/copenhagen-2019.webp', alt: 'Ryan and Daniel outside Mikkeller', lat: 55.693, lon: 12.612, tilt: 2, w: 675, h: 900,
    caption: 'Outside Mikkeller with Daniel', place: 'Copenhagen, Denmark', year: 2019 },
  { src: '/about/stonehenge-2019.webp', alt: 'Ryan at Stonehenge', lat: 51.179, lon: -1.826, tilt: -4, w: 675, h: 900,
    caption: 'At Stonehenge', place: 'Wiltshire, England', year: 2019 },
  { src: '/about/plitvice-2019.webp', alt: 'Ali and Ryan jumping in front of a waterfall', lat: 44.88, lon: 15.62, tilt: 3.5, w: 675, h: 900,
    caption: 'Jumping at the falls with Ali', place: 'Plitvice Lakes, Croatia', year: 2019 },
  { src: '/about/setenil-2019.webp', alt: 'Ryan above Setenil de las Bodegas', lat: 36.864, lon: -5.18, tilt: -2, w: 675, h: 900,
    caption: 'Above the town', place: 'Setenil de las Bodegas, Spain', year: 2019 },
  { src: '/about/segovia-2019.webp', alt: 'Ryan at the Segovia aqueduct', lat: 40.948, lon: -4.118, tilt: 2.5, w: 675, h: 900,
    caption: 'At the Roman aqueduct', place: 'Segovia, Spain', year: 2019 },
  { src: '/about/ouderkerk-2019.webp', alt: 'Ryan with a rental bike in front of a windmill', lat: 52.295, lon: 4.912, tilt: 2.5, w: 675, h: 900,
    caption: 'Biking past a windmill', place: 'Ouderkerk, Netherlands', year: 2019 },
  { src: '/about/stockholm-2019.webp', alt: 'A selfie in Stortorget, the square in Stockholm’s old town', lat: 59.325, lon: 18.071, tilt: -3, w: 900, h: 675,
    caption: 'In the old town with Ali', place: 'Stockholm, Sweden', year: 2019 },
  { src: '/about/giants-causeway.webp', alt: 'Ryan climbing a path above the Giant’s Causeway', lat: 55.241, lon: -6.512, tilt: 3, w: 900, h: 675,
    caption: 'Above the Giant’s Causeway', place: 'Bushmills, Northern Ireland', year: 2019 },
  { src: '/about/porto-2020.webp', alt: 'Ryan beside a boat on the Douro', lat: 41.14, lon: -8.61, tilt: -3, w: 900, h: 675,
    caption: 'By the Douro River', place: 'Porto, Portugal', year: 2020 },
  { src: '/about/lisbon-2021.webp', alt: 'Ryan on a stone stairway in Lisbon', lat: 38.716, lon: -9.135, tilt: 3, w: 675, h: 900,
    caption: 'On the stairs', place: 'Lisbon, Portugal', year: 2021 },
  { src: '/about/san-sebastian-2023.webp', alt: 'Ryan and Ali in front of Eduardo Chillida’s Comb of the Wind sculpture by the sea', lat: 43.3215, lon: -2.005, tilt: -2.5, w: 900, h: 675,
    caption: 'At a Chillida sculpture with Ali', place: 'San Sebastián, Spain', year: 2023 },
  { src: '/about/frankfurt-2024.webp', alt: 'Ryan, Ali, and two family members on the Römerberg in Frankfurt', lat: 50.1106, lon: 8.6821, tilt: 3, w: 675, h: 900,
    caption: 'Exploring with Ali’s German aunt', place: 'Frankfurt, Germany', year: 2024 },
  { src: '/about/lake-brienz-2024.webp', alt: 'Ryan hiking above Lake Brienz', lat: 46.75, lon: 7.98, tilt: -2.5, w: 675, h: 900,
    caption: 'Hiking above Lake Brienz', place: 'Brienz, Switzerland', year: 2024 },
  { src: '/about/keflavik-2024.webp', alt: 'Ryan on the rocky shore below a lighthouse', lat: 64.0, lon: -22.56, tilt: 3.5, w: 675, h: 900,
    caption: 'Exploring the shore', place: 'Keflavík, Iceland', year: 2024 },
  { src: '/about/dordogne-2025.webp', alt: 'Ryan paddling on the Dordogne, with a red canoe behind him', lat: 44.825, lon: 1.183, tilt: -2.5, w: 900, h: 675,
    caption: 'Kayaking on the Dordogne', place: 'La Roque-Gageac, France', year: 2025 },
  { src: '/about/mont-saint-michel-2025.webp', alt: 'Ryan on the footbridge in front of Mont-Saint-Michel', lat: 48.636, lon: -1.511, tilt: 2.5, w: 675, h: 900,
    caption: 'Cold day at Mont-Saint-Michel', place: 'Normandy, France', year: 2025 },
  { src: '/about/marseille-2025.webp', alt: 'Ryan in the arcades of La Vieille Charité', lat: 43.300, lon: 5.367, tilt: 2.5, w: 900, h: 675,
    caption: 'La Vieille Charité', place: 'Marseille, France', year: 2025 },
  { src: '/about/ali-ryan-wedding.webp', alt: 'Ali and Ryan on their wedding day', lat: 48.23, lon: 3.14, tilt: -4, w: 900, h: 675,
    caption: 'At a chateau wedding with Ali', place: 'Vallery, France', year: 2025 },
  { src: '/about/ryan-owl.webp', alt: 'Ryan holding an owl', lat: 51.99, lon: -1.74, tilt: 3, w: 900, h: 675,
    caption: 'At the Batsford Arboretum', place: 'Moreton-in-Marsh, England', year: 2025 },
  { src: '/about/ali-ryan-italy.webp', alt: 'Ali and Ryan in Italy', lat: 40.63, lon: 14.6, tilt: -2.5, w: 900, h: 677,
    caption: 'Rainy winter day with Ali', place: 'Amalfi, Italy', year: 2025 },
  { src: '/about/alleghe-2026.webp', alt: 'Ryan with a coffee on a balcony in the Dolomites', lat: 46.406, lon: 12.022, tilt: 2.5, w: 675, h: 900,
    caption: 'Coffee on the balcony', place: 'Alleghe, Italy', year: 2026 },
  { src: '/about/budapest-2026.webp', alt: 'Ryan and his parents at Fisherman’s Bastion at night, with the Parliament lit up behind them', lat: 47.502, lon: 19.035, tilt: -2.5, w: 675, h: 900,
    caption: 'With my parents', place: 'Budapest, Hungary', year: 2026 },
]

const THREADS_BY_STORY = {}
THREADS.forEach(t => t.chapters.forEach((c, i) => c.stories.forEach(id => {
  const list = (THREADS_BY_STORY[id] ||= [])
  if (!list.some(x => x.slug === t.slug)) list.push({ slug: t.slug, title: t.title, kind: t.kind, chapter: i })
})))
// Lets story and landmark views open a thread without passing props through
// every layer: { open(slug, chapter), current: slug of the open thread }.
const ThreadContext = createContext({ open: () => {}, current: null })

const THREAD_ICON = <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M10.5 0H13c0.5523 0 1 0.447715 1 1v2.5c0 0.55228 -0.4477 1 -1 1h-0.9179l-0.8988 2.51676C11.648 7.10284 12 7.51031 12 8v2.5c0 0.5523 -0.4477 1 -1 1H8.5c-0.55228 0 -1 -0.4477 -1 -1V8.69541L5.62635 6.99209C5.58497 6.99731 5.5428 7 5.5 7H4.23131l-0.53964 2.51835c0.46059 0.08941 0.80833 0.49495 0.80833 0.98165V13c0 0.5523 -0.44772 1 -1 1H1c-0.552285 0 -1 -0.4477 -1 -1v-2.5c0 -0.55229 0.447715 -1 1 -1h1.16155l0.54508 -2.54372C2.2975 6.83091 2 6.4502 2 6V3.5c0 -0.55228 0.44772 -1 1 -1h2.5c0.55228 0 1 0.44772 1 1v2.25913l1.50743 1.3704C8.15283 7.04707 8.32092 7 8.5 7h1.09646l0.89284 -2.50006C9.94196 4.49423 9.5 4.04873 9.5 3.5V1c0 -0.552285 0.44772 -1 1 -1Z" /></svg>

// Small "thread" pills on a story or landmark, one per thread it's part of.
function ThreadLinks({ ids, onDark, heading }) {
  const { open, current } = useContext(ThreadContext)
  const seen = new Set(), links = []
  ids.forEach(id => (THREADS_BY_STORY[id] || []).forEach(t => {
    if (t.slug === current || seen.has(t.slug)) return
    seen.add(t.slug); links.push(t)
  }))
  if (!links.length) return null
  const pills = (
    <span className={'thread-pills' + (onDark ? ' thread-pills--dark' : '')}>
      {links.map(t => (
        <button key={t.slug} type="button" className="thread-pill" onClick={() => open(t.slug)} title={`Open the ${t.title} thread`}>
          {THREAD_ICON}
          <span>{t.title}</span>
        </button>
      ))}
    </span>
  )
  if (!heading) return pills
  // At the foot of a landmark: the threads its stories belong to.
  return (
    <div className="dig-deeper">
      <div className="dig-deeper__heading">{heading}</div>
      <p className="dig-deeper__note">Stories from this place also appear in these threads.</p>
      {pills}
    </div>
  )
}

// The painting or sculpture a story is about, so you can see it while you
// decide whether to listen or watch. Mapped by story id in
// src/data/story-artworks.json; the images are copied from Commons into the
// thread photo store (scripts/fetch-thread-photos.mjs). It closes the story,
// running edge to edge to the bottom of the frame; tap for full screen,
// where its title, artist, and location appear.
const photoCredit = p => creditName(p.author) + (p.license ? ` · ${p.license}` : '')
function StoryArtwork({ storyId }) {
  const [open, setOpen] = useState(false)
  const key = STORY_ARTWORKS.stories[storyId]
  const a = key && STORY_ARTWORKS.artworks[key]
  const photo = a && THREAD_PHOTOS[a.image]
  if (!photo) return null
  return (
    <figure className="artwork">
      <button type="button" className="artwork__main" onClick={() => setOpen(true)} aria-label={`See ${a.title} full screen`}>
        <img src={photo.src} alt={`${a.title} by ${a.artist}`} width={photo.w} height={photo.h} loading="lazy" />
      </button>
      {open && <ArtworkViewer artwork={a} photo={photo} onClose={() => setOpen(false)} />}
    </figure>
  )
}

function ArtworkViewer({ artwork, photo, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="artwork-viewer" role="dialog" aria-label={artwork.title} onClick={onClose}>
      <img className="artwork-viewer__img" src={photo.src} alt={artwork.title} />
      <div className="artwork-viewer__bar" onClick={e => e.stopPropagation()}>
        <div className="artwork-viewer__title">{artwork.title}</div>
        <div className="artwork-viewer__sub">{artwork.artist}, {artwork.date} · {[artwork.medium, artwork.where].filter(Boolean).join(' · ')}</div>
        {photo.page
          ? <a className="artwork-viewer__credit" href={photo.page} target="_blank" rel="noreferrer">{photoCredit(photo)}</a>
          : <span className="artwork-viewer__credit">{photoCredit(photo)}</span>}
      </div>
      <button type="button" className="artwork-viewer__close" onClick={onClose} aria-label="Close">×</button>
    </div>,
    document.body
  )
}

// Ryan’s own short take on a landmark he has visited, with his photo.
function RyanTake({ take, onDark }) {
  if (!take?.text) return null
  return (
    <div className={'ryan-take' + (onDark ? ' ryan-take--dark' : '')}>
      <img className="ryan-take__avatar" src="/ryan-avatar.webp" alt="Ryan" width="40" height="62" />
      <div className="ryan-take__body">
        <div className="ryan-take__label">Ryan’s take</div>
        <p className="ryan-take__text">{take.text}</p>
      </div>
    </div>
  )
}

function LandmarkDetail({ story, onOpenStory, omdbCache, bookCache, saveItem }) {
  const lm = story.landmark
  if (lm.photo) {
    // Photo header, like the city page: the place's photo, darkened, with its
    // name over it, fading into the page. Credit line underneath (the
    // licence requires it).
    return (
      <>
        {/* Photo, credit and description sit on the city page's royal blue;
            only the stories below get the white background. */}
        <div className="landmark-top">
          <div className="landmark-hero">
            <img className="landmark-hero__img" src={lm.photo.src} alt={lm.name} />
            <div className="landmark-hero__overlay" />
          </div>
          <SaveButton item={saveItem} variant="pill" className="landmark-top__save" />
          {/* Type and name stacked left above the description, so the photo
              stays clear. No story count: the stories are listed right below. */}
          <div className="landmark-top__heading">
            <div className="landmark-hero__type">{lm.label || LANDMARK_TYPE_LABEL[lm.type] || 'Landmark'}</div>
            <div className="landmark-hero__name">{lm.name}</div>
          </div>
          <p className="landmark-top__desc">{lm.description}</p>
          <RyanTake take={lm.take} onDark />
          <a className="landmark-hero__credit" href={lm.photo.page} target="_blank" rel="noreferrer">Photo: {creditName(lm.photo.author)}{lm.photo.license ? ` · ${lm.photo.license}` : ''}</a>
        </div>
        <div className="landmark-detail__stories">
          <LandmarkStories story={story} onOpenStory={onOpenStory} omdbCache={omdbCache} bookCache={bookCache} />
          <ThreadLinks ids={lm.members.map(m => m.id)} heading="Dig deeper" />
        </div>
      </>
    )
  }
  return (
    <>
      <div className="story-modal__header">
        <SaveButton item={saveItem} className="story-modal__save" />
        <LandmarkBadge type={lm.type} large />
        <div className="story-modal__header-text">
          <div className="story-modal__type">{lm.label || LANDMARK_TYPE_LABEL[lm.type] || 'Landmark'}</div>
        </div>
      </div>
      <h2 className="story-modal__title">{lm.name}</h2>
      <p className="story-modal__desc">{lm.description}</p>
      <RyanTake take={lm.take} />
      <div className="landmark-detail__stories">
        <LandmarkStories story={story} onOpenStory={onOpenStory} omdbCache={omdbCache} bookCache={bookCache} />
        <ThreadLinks ids={lm.members.map(m => m.id)} heading="Dig deeper" />
      </div>
    </>
  )
}

// A landmark's stories, grouped by media type under narrow sticky dividers
// with the type's icon, types in alphabetical order.
// Order of the media groups inside a landmark. Anything not listed (TV
// sits after Movies) goes at the end, alphabetically.
const LANDMARK_GROUP_ORDER = ['Videos', 'Podcasts', 'Books', 'Movies', 'TV', 'Music', 'Tours']
function landmarkOrder(label) {
  const i = LANDMARK_GROUP_ORDER.indexOf(label)
  return i === -1 ? 100 + label.charCodeAt(0) : i
}

function LandmarkStories({ story, onOpenStory, omdbCache, bookCache }) {
  const groups = FILTERS.slice(1).filter(f => f.types.length)
    .map(f => ({ f, items: story.landmark.members.filter(m => f.types.includes((m.mediaType || '').toLowerCase())) }))
    .filter(g => g.items.length)
    .sort((a, b) => landmarkOrder(a.f.label) - landmarkOrder(b.f.label))
  return groups.map(({ f, items }) => (
    <div key={'g-' + f.label} className="sticky-group">
      <div className="story-group-heading landmark-group-heading">
        <span className="landmark-group-heading__icon">{TYPE_ICONS[f.icon]}</span>
        {f.label}
      </div>
      {items.map(m => (
        <StoryItem key={m.id} story={m} onSelect={s => onOpenStory({ ...s, fromLandmark: story })} omdbData={omdbCache?.[m.imdbId]} bookData={bookCache?.[m.isbn]} />
      ))}
    </div>
  ))
}

function BackToLandmark({ story, onOpen }) {
  if (!story?.fromLandmark) return null
  return (
    <button type="button" className="back-to-landmark" onClick={() => onOpen(story.fromLandmark)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
      {story.fromLandmark.landmark.name}
    </button>
  )
}

// The little spiral-bound desk-calendar date, used in the list and the pop-up.
// iPhone Safari can't show Layered City full screen (it keeps its own bars),
// but the home-screen app can. Suggest it once, to iPhone Safari visitors only;
// dismissing it is remembered on this device.
function HomeScreenTip() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const ua = navigator.userAgent
    const iphoneSafari = /iPhone|iPod/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
    const standalone = navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches
    let dismissed = false
    try { dismissed = localStorage.getItem('lc-home-tip') === 'dismissed' } catch {}
    if (iphoneSafari && !standalone && !dismissed) {
      const t = setTimeout(() => setShow(true), 2500)
      return () => clearTimeout(t)
    }
  }, [])
  if (!show) return null
  const close = () => { setShow(false); try { localStorage.setItem('lc-home-tip', 'dismissed') } catch {} }
  return (
    <div className="home-tip" role="dialog" aria-label="Add Layered City to your Home Screen">
      <img className="home-tip__icon" src="/apple-touch-icon.png" alt="" />
      <div className="home-tip__text">
        <div className="home-tip__title">Get the full-screen app</div>
        <div className="home-tip__how">
          Tap <span className="home-tip__glyph" aria-label="Share">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>
          </span> Share, then “Add to Home Screen”.
        </div>
      </div>
      <button type="button" className="home-tip__close" onClick={close} aria-label="Dismiss">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
      </button>
    </div>
  )
}

function EventDate({ event }) {
  const badge = eventDateBadge(event)
  return (
    <div className={'event-item__date' + (badge.range ? ' event-item__date--range' : '')}>
      <span className="event-item__date-top">{badge.top}</span>
      <span className="event-item__date-main">{badge.main}</span>
      {badge.bottom && <span className="event-item__date-bottom">{badge.bottom}</span>}
    </div>
  )
}

// English title first where the original is foreign, original in brackets
// underneath, as with Food.
function EventTitle({ event, className }) {
  return (
    <div className={className}>
      {event.titleEnglish || event.title}
      {event.titleEnglish && <span className="food-item__name-local">({event.title})</span>}
    </div>
  )
}

function EventFact({ icon, children }) {
  if (!children) return null
  return <div className="event-item__fact"><span className="story-modal__meta-icon">{icon}</span><span>{children}</span></div>
}

// List row: just enough to scan (date, what, where, when, one line of what it
// is). Everything else lives in the pop-up, as with the other media types.
function EventItem({ story, occurrence, onSelect }) {
  // A weekly regular is listed under each of its days; the row (and the pop-up
  // it opens) shows that day's date rather than the next one.
  const e = occurrence || story.event
  return (
    <div className="event-item event-item--row" onClick={() => onSelect(occurrence ? { ...story, event: occurrence } : story)}>
      <EventDate event={e} />
      <div className="event-item__body">
        <div className="event-item__cat">{e.category}</div>
        <EventTitle event={e} className="event-item__title" />
        <div className="event-item__facts">
          <EventFact icon={META_ICONS.place}>{[e.venue, e.hours].filter(Boolean).join(' · ')}</EventFact>
        </div>
        <div className="event-item__desc">{e.description}</div>
      </div>
    </div>
  )
}

function EventsPanel({ city, stories: allEventStories, group, onGroup, onSelect }) {
  const groups = EVENT_GROUPS.filter(g => allEventStories.some(s => eventGroupOf(s.event) === g.label))
  const stories = group === 'All' ? allEventStories : allEventStories.filter(s => eventGroupOf(s.event) === group)
  const chips = groups.length > 1 && (
    <div className="event-chips" role="group" aria-label="Kind of event">
      {['All', ...groups.map(g => g.label)].map(label => (
        <button key={label} type="button" className={'event-chip' + (group === label ? ' is-active' : '')} aria-pressed={group === label} onClick={() => onGroup(label)}>{label}</button>
      ))}
    </div>
  )
  if (!allEventStories.length) {
    return <div style={{padding:'40px',textAlign:'center',color:'var(--ink-xlight)',fontFamily:'var(--font-display)',fontStyle:'italic',fontSize:'17px'}}>Nothing listed for {city.name} right now.</div>
  }
  const byId = Object.fromEntries(stories.map(s => [s.event.id, s]))
  return (
    <>
      {chips}
      {groupEvents(stories.map(s => s.event)).map(g => (
        <div key={'g-' + g.key} className="sticky-group">
          <div className="story-group-heading story-group-heading--events">{g.label}</div>
          {g.events.map(e => <EventItem key={g.key + e.id} story={byId[e.id]} occurrence={e} onSelect={onSelect} />)}
        </div>
      ))}
    </>
  )
}

// Google Maps directions to the venue, from wherever the traveller is now.
// The venue name plus city lets Maps show the place (hours, photos) rather than
// a bare pin; the coordinates go along as a fallback hint.
function directionsUrl(e, story) {
  const city = story.city || ''
  const dest = encodeURIComponent([e.venue, city].filter(Boolean).join(', '))
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=transit`
}

// The full event, shared by the desktop pop-up and the mobile detail panel.
function EventDetail({ story }) {
  const e = story.event
  return (
    <>
      <div className="story-modal__header">
        <EventDate event={e} />
        <div className="story-modal__header-text">
          <div className="story-modal__type">{e.category}</div>
          <div className="story-modal__channel">at {story.locationName}</div>
        </div>
      </div>
      <EventTitle event={e} className="story-modal__title" />
      <div className="story-modal__why">What is it?</div>
      <p className="story-modal__desc">{e.description}</p>
      {e.why && (
        <>
          <div className="story-modal__why">Why go?</div>
          <p className="story-modal__desc">{e.why}</p>
        </>
      )}
      <div className="event-modal__facts">
        <EventFact icon={META_ICONS.place}>{story.locationName}</EventFact>
        <EventFact icon={META_ICONS.year}>{eventDateText(e)}</EventFact>
        <EventFact icon={META_ICONS.duration}>{e.hours}</EventFact>
        <EventFact icon={META_ICONS.price}>{e.price}</EventFact>
        <EventFact icon={META_ICONS.language}>{e.language}</EventFact>
      </div>
      {(e.url || story.location) && (
        <div className="story-modal__btn-row event-modal__btns">
          {e.url && (
            <a href={e.url} target="_blank" rel="noreferrer" className="story-modal__btn">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="story-modal__btn-icon"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2M13 17v2M13 11v2"/></svg>
              {e.linkLabel && /ticket/i.test(e.linkLabel) ? 'Get tickets' : 'Details and tickets'}
            </a>
          )}
          {story.location && (
            <a href={directionsUrl(e, story)} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--secondary">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="story-modal__btn-icon"><path d="M3 11l19-9-9 19-2-8-8-2z"/></svg>
              Get directions
            </a>
          )}
        </div>
      )}
    </>
  )
}

function FoodItem({ food, cityName }) {
  return (
    <div className={'food-item' + (food.audioUrl ? ' food-item--audio' : '')}>
      {/* The local name spoken in the city's voice (generated audio). */}
      {food.audioUrl && <span className="food-item__audio"><WordAudioButton url={food.audioUrl} label={food.name} /></span>}
      {food.image ? (
        <img
          className={'food-item__img' + (food.image.startsWith('/food/') ? ' food-item__img--repo' : '')}
          src={sizedAsset(food.image, 240)} alt={food.name} loading="lazy" />
      ) : (
        <div className="food-item__img food-item__img--placeholder">{TYPE_ICONS.food}</div>
      )}
      <div className="food-item__body">
        {/* Most dishes carry only their local name, because that is what English
            speakers say — bitterballen, stroopwafel. Where a traveler is more
            likely to meet it in English, that leads and the local name follows. */}
        <div className="food-item__name">
          {food.englishName || food.name}
          {food.englishName && <span className="food-item__name-local">({food.name})</span>}
        </div>
        <div className="food-item__desc">{food.description}</div>
        <a
          className="food-item__map"
          href={mapsSearchUrl(food.name, cityName)}
          target="_blank"
          rel="noreferrer"
          aria-label={`Find ${food.name} on Google Maps`}
        >
          Find it on Google Maps
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M7 17 17 7M9 7h8v8"/>
          </svg>
        </a>
      </div>
    </div>
  )
}

// The threads with a chapter in a city, in the Threads tab's order, each with
// the chapters (0-based) that happen there.
function threadsInCity(name) {
  return THREADS.map(t => ({ t, chs: t.chapters.flatMap((c, i) => (c.city === name || c.points?.some(p => p.label === name)) ? [i] : []) }))
    .filter(x => x.chs.length)
}
const listAnd = a => a.length < 3 ? a.join(' and ') : a.slice(0, -1).join(', ') + ', and ' + a[a.length - 1]

function CityThreadItem({ t, chs, onOpen }) {
  const n = t.chapters.length
  const where = (chs.length === 1 ? `Chapter ${chs[0] + 1}` : `Chapters ${listAnd(chs.map(i => i + 1))}`) + ` of ${n}`
  return (
    <div className="story-item city-thread" role="link" tabIndex={0} onClick={() => onOpen(t.slug)} onKeyDown={e => { if (e.key === 'Enter') onOpen(t.slug) }}>
      <span className="story-item__icon-viz">
        {THREAD_PHOTOS[t.image]
          ? <img className="story-item__icon-podcast city-thread__thumb" src={threadThumb(t.image)} alt="" style={t.imagePos ? { objectPosition: t.imagePos } : undefined} />
          : <span className="story-item__icon-podcast city-thread__thumb" />}
      </span>
      <div className="story-item__body">
        <div className="story-item__title">{t.title}</div>
        <div className="story-item__meta">
          <span className="story-item__type">Thread</span>
          <span className="story-item__source">{t.kind}</span>
        </div>
        <div className="city-thread__here"><span className="city-thread__ch">{where}</span> {t.chapters[chs[0]].heading}</div>
      </div>
    </div>
  )
}

// Phones get a floating tab bar at the bottom instead of the tabs under the
// logo. It only ever calls onSelect, so an iOS app can swap in Apple's native
// tab bar later and drive the same function.
const TAB_ICONS = {
  cities: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18" /><path d="M5 21V8l5-3v16" /><path d="M10 21V3l9 4v14" /><path d="M13.5 9h2M13.5 12.5h2M13.5 16h2M6.8 11h1M6.8 14.5h1" /></svg>,
  threads: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="5" cy="18" r="2.2" /><circle cx="12" cy="7" r="2.2" /><circle cx="19" cy="15" r="2.2" /><path d="M6.4 16.3 10.6 8.8M13.6 8.6l4 4.6" /></svg>,
  about: ACCOUNTS_ON
    ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.6" /><path d="M12 11v5.2" /><circle cx="12" cy="7.8" r=".4" fill="currentColor" /></svg>
    : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5c1.2-3.8 4.2-5.6 7.5-5.6s6.3 1.8 7.5 5.6" /></svg>,
  account: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.6" /><path d="M4.5 20.5c1.2-3.8 4.2-5.6 7.5-5.6s6.3 1.8 7.5 5.6" /></svg>,
}
const INFO_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="8.6" /><path d="M12 11v5.2" /><circle cx="12" cy="7.8" r=".4" fill="currentColor" /></svg>
const TABS = [['cities', 'Cities'], ['threads', 'Threads'], ['about', 'About'], ...(ACCOUNTS_ON ? [['account', 'Account']] : [])]
const TAB_PATHS = { about: '/about', threads: '/threads', account: '/account' }

function TabBar({ active, onSelect }) {
  return (
    <nav className={'tab-bar' + (TABS.length > 3 ? ' tab-bar--four' : '')} aria-label="Sections">
      {TABS.map(([k, label]) => (
        <button key={k} type="button" className={'tab-bar__tab' + (active === k ? ' is-active' : '')} aria-current={active === k ? 'page' : undefined} onClick={() => onSelect(k)}>
          {k === 'account' ? <Avatar className="tab-avatar" fallback={TAB_ICONS[k]} /> : TAB_ICONS[k]}
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

// The city's short history, at the top of its page: a photo, the title, and
// a Listen button when it has been narrated. The minutes are worked out at build
// time (vite.config.js), so the button is right from the first frame.
function CityStoryCard({ t, onOpen }) {
  const min = AUDIO_MINUTES[t.slug] || 0
  const photo = THREAD_PHOTOS[t.image]
  return (
    <div className="city-story" role="link" tabIndex={0} onClick={() => onOpen(t.slug)} onKeyDown={e => { if (e.key === 'Enter') onOpen(t.slug) }}>
      {photo && <img className="city-story__img" src={threadThumb(t.image)} alt="" style={t.imagePos ? { objectPosition: t.imagePos } : undefined} />}
      <div className="city-story__body">
        <div className="city-story__title">
          {/^A short history of /.test(t.title)
            ? <>A short history<br />{t.title.slice('A short history '.length)}</>
            : t.title}
        </div>
      </div>
      <span className="city-story__btn">
        {min
          ? <><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>{min} min</>
          : 'Read'}
      </span>
    </div>
  )
}

// The threads that pass through the city, listed in a panel above the
// currency cheat sheet so they're visible without opening a section.
function CityThreadsWidget({ city, onOpen }) {
  const items = threadsInCity(city.name)
  if (!items.length) return null
  return (
    <div className="city-threads-widget">
      <div className="city-threads-widget__title">Threads through {city.name}</div>
      <div className="city-threads-widget__tags">
        {items.map(({ t }) => (
          <button key={t.slug} type="button" className="city-threads-widget__tag" onClick={() => onOpen(t.slug)}>{t.title}</button>
        ))}
      </div>
    </div>
  )
}

function CityOverview({ landmarkCount = 0, onOpenThread, city, stories, storiesLoading, foods, foodsLoading, words, wordsLoading, onSelectFilter }) {
  const loading = storiesLoading || foodsLoading || wordsLoading
  const wordCount = city.wordsPublished ? words.length : 0
  const sections = loading ? [] : FILTERS.slice(1).filter(f => !f.hidden && !f.threads)
    .map(f => ({ filter: f, count: f.threads ? threadsInCity(city.name).length : f.landmarks ? landmarkCount : f.events ? upcomingEvents(city.name).length : f.words ? wordCount : f.food ? foods.length : stories.filter(s => f.types.includes((s.mediaType || '').toLowerCase())).length }))
    .filter(({ filter, count }) => count > 0 || filter.alwaysShow)
  return (
    <div className="city-overview">
      <CityHero city={city} />
      {CITY_STORIES[city.name] && onOpenThread && <CityStoryCard t={CITY_STORIES[city.name]} onOpen={onOpenThread} />}
      {loading ? (
        <div className="city-overview__loading">Loading…</div>
      ) : (
      <>
      {OVERVIEW_GROUPS.map((group, gi) => {
        const groupSections = sections
          .filter(s => (s.filter.group || 'media') === group.key)
          .sort((a, b) => a.filter.label.localeCompare(b.filter.label))
        if (!groupSections.length) return null
        return (
        <div key={group.key}>
        <div className={'overview-group-heading' + (OVERVIEW_GROUPS.slice(0, gi).some(g => sections.some(s => (s.filter.group || 'media') === g.key)) ? '' : ' overview-group-heading--first')}>{group.heading(city.name)}</div>
        <div className="overview-list">
        {groupSections.map(({ filter, count }) => (
          <div key={filter.label} className="overview-item" onClick={() => onSelectFilter(filter.label)}>
            <div className={'overview-item__icon-wrap' + (filter.icon === 'audiotour' ? ' overview-item__icon-wrap--tour' : '')}>{TYPE_ICONS[filter.icon]}</div>
            <div className="overview-item__body">
              <div className="overview-item__label">{filter.label}</div>
              <div className="overview-item__line">{sectionLine(filter, count, city)}</div>
            </div>
            <svg className="overview-item__arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 18l6-6-6-6"/></svg>
          </div>
        ))}
        </div>
        </div>
        )
      })}
      {onOpenThread && <CityThreadsWidget city={city} onOpen={onOpenThread} />}
      <CurrencyCheatSheet city={city} />
      {city.quote && (
        <div className="city-quote">
          <div className="city-quote__text">“{city.quote}”</div>
          {city.quoteAttribution && (
            <div className="city-quote__attribution">{city.quoteAttribution}</div>
          )}
        </div>
      )}
      </>
      )}
    </div>
  )
}

function capFirst(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

// Render lightweight inline markdown: **bold** and *italic*.
function renderInline(text) {
  if (!text) return text
  const nodes = []
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g
  let last = 0, m, key = 0
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index))
    if (m[1] != null) nodes.push(<strong key={key++}>{m[1]}</strong>)
    else nodes.push(<em key={key++}>{m[2]}</em>)
    last = re.lastIndex
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

// Display a release year with an era. Negative years are BCE; ancient positive
// years (pre-1000) get a "CE" for clarity; modern years show bare. Sorting still
// uses the raw signed number, so BCE texts order before CE ones.
function formatYear(y) {
  if (y == null || y === '') return y
  const n = parseInt(y)
  if (isNaN(n)) return y
  if (n < 0) return `${-n} BCE`
  if (n < 1000) return `${n} CE`
  return String(n)
}

function mediaTypeLabel(type) {
  if (!type) return 'Story'
  const t = type.toLowerCase()
  if (t === 'podcast') return 'Podcast'
  if (t === 'video') return 'Video'
  if (t === 'audiotour') return 'Audio tour'
  if (t === 'movie') return 'Movie'
  if (t === 'tv') return 'TV'
  if (t === 'book') return 'Book'
  if (t === 'music') return 'Song'
  return type
}

function iconShape(type) {
  if (!type) return 'podcast'
  return type.toLowerCase() === 'video' ? 'video' : 'podcast'
}

// JustWatch tokenizes the search query, so a trailing release year ranks every
// unrelated title that shares that number ("Gloomy Sunday 1999" → "Space: 1999").
// Drop a trailing release year from JustWatch search URLs. Left intact: mid-string
// years, a title that is only a year ("1984"), and an implausibly old trailing
// year (< 1930) that is almost certainly part of the title, not a release year —
// e.g. the documentary "Paris 1900", which searches correctly as-is.
function cleanWatchUrl(url) {
  if (!url || !url.includes('justwatch.com')) return url
  try {
    const u = new URL(url)
    const q = u.searchParams.get('q')
    if (!q) return url
    const stripped = q.replace(/\s+((?:19|20)\d{2})\s*$/, (full, yr) =>
      Number(yr) >= 1930 ? '' : full
    ).trim()
    if (stripped && stripped !== q) {
      u.searchParams.set('q', stripped)
      return u.toString()
    }
    return url
  } catch {
    return url
  }
}

function movieBtnLabel(url) {
  if (!url) return 'Rent or buy'
  try {
    const host = new URL(url).hostname.replace('www.', '')
    if (host.includes('justwatch')) return 'Find where to watch'
    if (host.includes('amazon') || host.includes('primevideo')) return 'Rent or buy on Amazon'
    if (host.includes('apple') || host.includes('tv.apple')) return 'Rent or buy on Apple TV'
    if (host.includes('vimeo')) return 'Watch on Vimeo'
    if (host.includes('youtube') || host.includes('youtu.be')) return 'Watch on YouTube'
  } catch {}
  return 'Rent or buy'
}

function musicLinks(story) {
  const urls = [story.mediaUrl, story.secondaryUrl].filter(Boolean)
  let spotify = null, apple = null
  urls.forEach(u => {
    try {
      const host = new URL(u).hostname.replace('www.', '')
      if (host.includes('spotify')) spotify = u
      else if (host.includes('apple') || host.includes('itunes')) apple = u
    } catch {}
  })
  return { spotify, apple }
}

// Precise Goodreads / Bookshop links built from the ISBN. To earn affiliate
// commission later, set BOOKSHOP_AFFILIATE to your Bookshop.org affiliate id.
const BOOKSHOP_AFFILIATE = '126157'
const BOOKSHOP_MISSING = new Set(BOOKSHOP_MISSING_JSON.missing)
const BOOKSHOP_SWAP = BOOKSHOP_MISSING_JSON.swap || {}
const GOODREADS_MISSING = new Set(GOODREADS_MISSING_JSON.missing)
const bookshopBook = isbn => (BOOKSHOP_AFFILIATE ? `https://bookshop.org/a/${BOOKSHOP_AFFILIATE}/${isbn}` : `https://bookshop.org/book/${isbn}`)
function bookLinks(story) {
  const isbn = story.isbn ? String(story.isbn).replace(/[^0-9Xx]/g, '') : null
  return {
    // With an ISBN we build precise links, and the Bookshop one carries our
    // affiliate code. Some titles have no ISBN — fall back to the curated
    // search links stored on the entry (Goodreads = mediaUrl, Bookshop =
    // secondaryUrl) so their buttons still appear instead of vanishing.
    // A few editions aren't on Goodreads (src/data/goodreads-missing.json,
    // checked December 25, 2026); those search by title and author instead.
    goodreads: isbn && !GOODREADS_MISSING.has(isbn)
      ? `https://www.goodreads.com/search?q=${isbn}`
      : isbn
        ? `https://www.goodreads.com/search?q=${encodeURIComponent([story.title, story.creatorName].filter(Boolean).join(' '))}`
        : (story.mediaUrl || null),
    // Bookshop.org (US) doesn't carry every edition. src/data/bookshop-missing.json
    // lists the ISBNs it has no page for (checked December 23, 2026): those
    // link to the edition Bookshop does sell when one was found, otherwise to
    // a search by title and author, instead of a 404.
    bookshop: isbn && !BOOKSHOP_MISSING.has(isbn)
      ? bookshopBook(isbn)
      : isbn && BOOKSHOP_SWAP[isbn]
        ? bookshopBook(BOOKSHOP_SWAP[isbn])
        : isbn
        ? `https://bookshop.org/search?keywords=${encodeURIComponent([story.title, story.creatorName].filter(Boolean).join(' '))}`
        : (story.secondaryUrl || null),
  }
}

const GOODREADS_ICON = <img className="brand-favicon" src="/goodreads.png" alt="" aria-hidden="true" />
const BOOKSHOP_ICON = <span className="brand-favicon brand-favicon--bookshop" aria-hidden="true" />
const IMDB_ICON = <svg viewBox="0 0 24 24" fill="currentColor" className="story-modal__btn-icon"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>

// Movie/TV link row. Every film and show gets a JustWatch "Find where to
// watch" button: the stored JustWatch link if there is one, otherwise a
// JustWatch search for the title. A stored link to somewhere else (YouTube,
// Vimeo, Amazon…) is kept as its own button alongside. Then "View on IMDb",
// built from the imdb id. Shared by the desktop and mobile modals.
const isJustWatch = u => { try { return new URL(u).hostname.includes('justwatch') } catch { return false } }
function MovieButtons({ story }) {
  const stored = [story.mediaUrl, story.secondaryUrl].filter(Boolean)
  const jw = cleanWatchUrl(stored.find(isJustWatch) ||
    (story.title ? `https://www.justwatch.com/us/search?q=${encodeURIComponent(story.title.replace(/\s*\([^)]*\)\s*$/, ''))}` : null))
  const other = stored.find(u => !isJustWatch(u)) || null
  const imdb = story.imdbId ? `https://www.imdb.com/title/${story.imdbId}/` : null
  if (!jw && !other && !imdb) return null
  return (
    <>
    <div className="story-modal__btn-row">
      {jw && (
        <a href={jw} target="_blank" rel="noreferrer" className="story-modal__btn">
          {cloneElement(TYPE_ICONS.movie, { className: 'story-modal__btn-icon' })}
          Find where to watch
        </a>
      )}
      {imdb && (
        <a href={imdb} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--imdb">
          {IMDB_ICON}
          View on IMDb
        </a>
      )}
    </div>
    {/* A stored non-JustWatch link gets its own row, so three buttons never
        squeeze into one. */}
    {other && (
      <div className="story-modal__btn-row story-modal__btn-row--extra">
        <a href={other} target="_blank" rel="noreferrer" className="story-modal__btn">
          {cloneElement(TYPE_ICONS.movie, { className: 'story-modal__btn-icon' })}
          {movieBtnLabel(other)}
        </a>
      </div>
    )}
    </>
  )
}

const SPOTIFY_ICON = <svg viewBox="0 0 24 24" fill="currentColor" className="story-modal__btn-icon"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.52 17.34c-.24.36-.66.48-1.02.24-2.82-1.74-6.36-2.1-10.56-1.14-.42.12-.78-.18-.9-.54-.12-.42.18-.78.54-.9 4.56-1.02 8.52-.6 11.64 1.32.42.18.48.66.3 1.02zm1.44-3.3c-.3.42-.84.6-1.26.3-3.24-1.98-8.16-2.58-11.94-1.38-.48.12-1.02-.12-1.14-.6-.12-.48.12-1.02.6-1.14 4.38-1.32 9.78-.66 13.5 1.62.36.18.54.78.24 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.1 9.3c-.6.18-1.2-.18-1.38-.72-.18-.6.18-1.2.72-1.38 4.32-1.32 11.4-1.02 15.9 1.62.54.3.72 1.02.42 1.56-.3.42-1.02.6-1.56.3z"/></svg>
const APPLE_ICON = <svg viewBox="0 0 24 24" fill="currentColor" className="story-modal__btn-icon"><path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09l.01-.01zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
const OVERCAST_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="story-modal__btn-icon"><circle cx="12" cy="12" r="9"/><path d="M12 12l3-5" strokeLinecap="round"/><circle cx="15" cy="7" r="1.5" fill="currentColor" stroke="none"/></svg>

// Podcast listen links. Like musicLinks, classify the stored URLs (mediaUrl /
// secondaryUrl) by host so each streaming app gets its own branded button —
// mirroring the Music treatment. Overcast reads "Listen in Overcast"; anything
// unrecognized falls back to a single generic button (see the podcast branch).
const PODCAST_PLATFORMS = [
  { key: 'spotify',  match: h => h.includes('spotify'),                        label: 'Listen on Spotify',        icon: SPOTIFY_ICON,  cls: 'story-modal__btn--spotify' },
  { key: 'apple',    match: h => h.includes('apple') || h.includes('itunes'),  label: 'Listen on Apple Podcasts', icon: APPLE_ICON,    cls: 'story-modal__btn--apple' },
  { key: 'overcast', match: h => h.includes('overcast'),                       label: 'Listen in Overcast',       icon: OVERCAST_ICON, cls: 'story-modal__btn--overcast' },
]
function podcastLinks(story) {
  const urls = [story.mediaUrl, story.secondaryUrl].filter(Boolean)
  const out = []
  urls.forEach(u => {
    let host = ''
    try { host = new URL(u).hostname.replace('www.', '') } catch { return }
    const p = PODCAST_PLATFORMS.find(p => p.match(host))
    if (p && !out.some(o => o.key === p.key)) out.push({ url: u, ...p })
  })
  return out
}

function formatDuration(minutes, seconds) {
  if (!minutes && !seconds) return null
  const m = minutes || 0
  const s = seconds || 0
  if (m >= 60) {
    const h = Math.floor(m / 60)
    const rem = m % 60
    return rem > 0 ? h + 'h ' + rem + 'm' : h + 'h'
  }
  if (s > 0) return m + 'm ' + s + 's'
  return m + 'm'
}

// Audio-tour formatting. We store distance in km and show both km and miles,
// since the audience is split across metric and imperial.
const KM_TO_MI = 0.621371
const trimNum = n => (Number.isInteger(n) ? String(n) : n.toFixed(1))
const formatDistance = km => (km == null ? null : `${trimNum(km)} km · ${(km * KM_TO_MI).toFixed(1)} mi`)
const formatPrice = usd => (usd == null ? null : Number(usd) === 0 ? 'Free' : '$' + Number(usd).toFixed(2))
const formatStars = r => Number(r).toFixed(1)
// The duration · distance · price line shared by tour cards and modals.
const tourMeta = story => [formatDuration(story.minutes, story.seconds), formatDistance(story.distanceKm), formatPrice(story.priceUsd)].filter(Boolean).join(' · ')

function QualityStars({ rating, max = 5 }) {
  if (!rating) return null
  return (
    <div className="quality-stars">
      {Array.from({ length: max }).map((_, i) => (
        <svg key={i} className={"quality-star" + (i < rating ? " quality-star--filled" : "")} viewBox="2.6 1.2 18.8 18.8" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2.5l2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.7-5.2 2.7 1-5.9-4.3-4.1 5.9-.9z" strokeLinejoin="round" strokeLinecap="round"/>
        </svg>
      ))}
    </div>
  )
}

// Audio-tour rating: a gold-star decimal (e.g. 4.6/5) with its review count,
// styled like the IMDb / Goodreads rating rows used for films and books.
function TourRating({ story, compact }) {
  if (story.rating == null) return null
  const n = story.numberOfRatings
  return (
    <div className={compact ? 'story-item__imdb' : 'story-modal__imdb'}>
      <svg viewBox="0 0 24 24" fill="#f5c518" width={compact ? 12 : 14} height={compact ? 12 : 14}><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
      {formatStars(story.rating)}<span className={compact ? 'story-item__imdb-max' : 'story-modal__imdb-max'}>/5</span>
      {n != null && <span className={compact ? 'story-item__imdb-label' : 'story-modal__imdb-label'}> · {n} rating{n === 1 ? '' : 's'}</span>}
    </div>
  )
}

// Small filled icons for the modal's metadata block (Streamline: Tabler / Core).
const META_ICONS = {
  language: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18 3a4 4 0 0 1 4 4v8a4 4 0 0 1 -4 4h-4.724l-4.762 2.857a1 1 0 0 1 -1.508 -0.743l-0.006 -0.114v-2h-1a4 4 0 0 1 -3.995 -3.8l-0.005 -0.2v-8a4 4 0 0 1 4 -4z"/></svg>,
  place: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.364 4.636a9 9 0 0 1 0.203 12.519l-0.203 0.21 -4.243 4.242a3 3 0 0 1 -4.097 0.135l-0.144 -0.135 -4.244 -4.243A9 9 0 0 1 18.364 4.636zM12 8a3 3 0 1 0 0 6 3 3 0 0 0 0 -6z"/></svg>,
  duration: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 3.34A10 10 0 1 1 2 12l0.005 -0.324A10 10 0 0 1 17 3.34M11 7v5.022l0.003 0.054 0.02 0.135 0.005 0.025a1 1 0 0 0 0.056 0.165l0.04 0.082 0.062 0.099 0.07 0.087 0.075 0.074 0.094 0.075 0.08 0.052 0.07 0.035 0.132 0.051 0.135 0.031 0.082 0.01 0.124 0.002 0.113 -0.012 0.108 -0.024 0.106 -0.036 0.108 -0.051 0.065 -0.04 3.007 -2.004a1 1 0 1 0 -1.11 -1.664L13 10.13V7a1 1 0 0 0 -0.883 -0.993L12 6a1 1 0 0 0 -1 1"/></svg>,
  price: <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M14 7A7 7 0 1 1 0 7a7 7 0 0 1 14 0ZM7.75 3.25a0.75 0.75 0 0 0 -1.5 0v0.51a1.866 1.866 0 0 0 -0.2 3.678l1.474 0.323a0.5 0.5 0 0 1 -0.107 0.989h-0.834a0.5 0.5 0 0 1 -0.471 -0.333 0.75 0.75 0 0 0 -1.415 0.5c0.239 0.674 0.83 1.184 1.553 1.305v0.528a0.75 0.75 0 0 0 1.5 0v-0.528a2.001 2.001 0 0 0 0.094 -3.927l-1.473 -0.322a0.366 0.366 0 0 1 0.078 -0.723h0.968a0.497 0.497 0 0 1 0.471 0.333 0.75 0.75 0 1 0 1.415 -0.5A2 2 0 0 0 7.75 3.778V3.25Z"/></svg>,
  distance: <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M15.51189375 5.76015 5.76015 15.51119375c-0.437375 0.437475 -1.1466125 0.437475 -1.58399375 0L0.48810625 11.82384375c-0.437475 -0.43738125 -0.437475 -1.14661875 0 -1.58399375l2.0417625 -2.0417625c0.10936875 -0.1094875 0.2868125 -0.1094875 0.396175 0l2.4379375 2.43793125c0.2300875 0.22995 0.6070375 0.2161125 0.81964375 -0.03009375 0.1907125 -0.2300625 0.172425 -0.56810625 -0.042 -0.77625l-2.42393125 -2.4239375c-0.109025 -0.10928125 -0.109025 -0.2861875 0 -0.39546875l1.049925 -1.04993125c0.1093625 -0.1094875 0.2868125 -0.1094875 0.396175 0l2.43793125 2.4379375c0.23009375 0.22995 0.6070375 0.21610625 0.81965 -0.0301 0.1907125 -0.2300625 0.172425 -0.56810625 -0.042 -0.77625L5.9582375 5.16589375c-0.10901875 -0.1092875 -0.10901875 -0.28619375 0 -0.395475l1.04993125 -1.04993125c0.10928125 -0.10901875 0.2861875 -0.10901875 0.39546875 0l2.4379375 2.4379375c0.2301625 0.23045625 0.6076875 0.21660625 0.82034375 -0.0301 0.19053125 -0.2302375 0.1719375 -0.56829375 -0.04269375 -0.77624375l-2.4211375 -2.4260375c-0.10901875 -0.1092875 -0.10901875 -0.2861875 0 -0.395475l2.0417625 -2.0417625c0.437375 -0.437475 1.1466125 -0.437475 1.58399375 0l3.68805 3.68735c0.437475 0.43738125 0.437475 1.14661875 0 1.58399375Z"/></svg>,
  year: <svg viewBox="0 0 14 14" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M4.5 1c0 -0.552285 -0.44772 -1 -1 -1s-1 0.447715 -1 1v1h-1C0.671573 2 0 2.67157 0 3.5V5h14V3.5c0 -0.82843 -0.6716 -1.5 -1.5 -1.5h-0.9999V1c0 -0.552285 -0.4477 -1 -1 -1 -0.55229 0 -1.00001 0.447715 -1.00001 1v1H4.5V1ZM14 6.25H0v6.25c0 0.8284 0.671573 1.5 1.5 1.5h11c0.8284 0 1.5 -0.6716 1.5 -1.5V6.25Z"/></svg>,
}

// One icon + text item in the metadata block.
function MetaItem({ icon, children }) {
  if (!children) return null
  return (
    <span className="story-modal__meta-item">
      <span className="story-modal__meta-icon">{icon}</span>
      <span>{children}</span>
    </span>
  )
}

// Year / genre / duration (or tour duration / distance / price) as icon items.
// Genre borrows the media type's own section icon (music note, film, book).
function MetaFacts({ story }) {
  const t = story.mediaType?.toLowerCase()
  const duration = formatDuration(story.minutes, story.seconds)
  if (t === 'audiotour') {
    return (
      <>
        <MetaItem icon={META_ICONS.duration}>{formatDuration(story.minutes, story.seconds)}</MetaItem>
        <MetaItem icon={META_ICONS.distance}>{formatDistance(story.distanceKm)}</MetaItem>
        <MetaItem icon={META_ICONS.price}>{formatPrice(story.priceUsd)}</MetaItem>
      </>
    )
  }
  const genreIcon = TYPE_ICONS[t] || null
  const showYear = t === 'music' || t === 'book'
  const showGenre = showYear || t === 'movie' || t === 'tv'
  return (
    <>
      {showYear && <MetaItem icon={META_ICONS.year}>{formatYear(story.releaseYear)}</MetaItem>}
      {showGenre && <MetaItem icon={genreIcon}>{capFirst(story.genre)}</MetaItem>}
      <MetaItem icon={META_ICONS.duration}>{duration}</MetaItem>
    </>
  )
}

// The pinned place's plain-English name (story.locationName), shown on its own
// line at the bottom of the modal's metadata block.
function PlaceName({ name }) {
  if (!name) return null
  return (
    <div className="story-modal__place">
      <span className="story-modal__meta-icon">{META_ICONS.place}</span>
      <span>{name}</span>
    </div>
  )
}

const VOICEMAP_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="story-modal__btn-icon"><path d="M12 21s-6-5.3-6-10a6 6 0 0112 0c0 4.7-6 10-6 10z"/><circle cx="12" cy="11" r="2"/></svg>

function StoryIcon({ story, omdbData, bookData }) {
  const shape = iconShape(story.mediaType)
  const label = mediaTypeLabel(story.mediaType)
  const t = (story.mediaType || '').toLowerCase()
  const isBook = t === 'book'
  const isMusic = t === 'music'
  const isPodcast = t === 'podcast'
  const isMovieTV = t === 'movie' || t === 'tv'
  const isTour = t === 'audiotour'
  // Manual image override: wins over everything, for any media type. Lets us
  // supply a poster for a movie OMDb lacks (or whose URL has gone dead), or
  // correct a wrong auto-resolved book cover.
  const override = story.coverImageUrl
  const poster = omdbData?.poster
  const cover = story.bookCoverUrl || bookData?.cover
  // Priority: our own copy first (the repo, see utils/covers.js), then a
  // manual override, then the remote source. The copy wins over the override
  // because it is *made from* the override — a hand-pasted coverImageUrl is
  // still someone else's server. The nightly sync re-copies when the override
  // changes, so an edit shows up the next morning.
  const portraitSrc = story.coverAsset || override || poster || cover
  // OMDb poster URLs (and occasionally book covers) sometimes 404 after the
  // source drops the image. Treat a load failure like "no image" so we fall
  // through to the placeholder instead of rendering a broken-image icon.
  const [imgFailed, setImgFailed] = useState(false)
  // Books get a faux spine + a cover that swings open on hover. The cover layer
  // rotates around its left edge (the spine) to reveal a "pages" layer behind.
  const wrapBook = (el) => isBook ? (
    <span className="story-item__icon-book">
      <span className="story-item__icon-book__pages" aria-hidden="true" />
      <span className="story-item__icon-book__cover">{el}</span>
    </span>
  ) : el
  // Music album covers become record sleeves: on hover the sleeve tilts and a
  // vinyl disc slides out from the right.
  const wrapRecord = (el) => (
    <span className="story-item__icon-record">
      <span className="story-item__icon-record__vinyl" aria-hidden="true" />
      {el}
    </span>
  )
  // Podcast icons: on hover the cover art tilts and a soft ring of light pulses
  // out from behind it, like sound. (No equalizer overlay: it read as "now
  // playing", which nothing in the app does.)
  const wrapViz = (el) => (
    <span className="story-item__icon-viz story-item__icon-viz--podcast">
      {el}
      <span className="story-item__icon-viz__pulse" aria-hidden="true" />
    </span>
  )
  // Movie/TV posters are DVD/Blu-ray cases: on hover the case tilts and a shiny
  // disc slides out from the right.
  const wrapCase = (el) => (
    <span className="story-item__icon-case">
      <span className="story-item__icon-case__disc" aria-hidden="true" />
      {el}
    </span>
  )
  // Video channel avatars: on hover a royal-blue ring sweeps once around the circle,
  // like a progress bar filling, and a small play button pops in at the corner.
  const wrapVideo = (el) => (
    <span className="story-item__icon-reel">
      {el}
      <span className="story-item__icon-reel__ring" aria-hidden="true" />
      <span className="story-item__icon-reel__play" aria-hidden="true" />
    </span>
  )
  // Tour covers look like a haphazard little stack of Polaroids — a few blank
  // ones tilted behind the real photo on top. On hover a white "camera flash"
  // fires, then the top image develops from washed-out to full colour.
  const wrapTour = (el) => (
    <span className="story-item__icon-tourstack">
      <span className="story-item__icon-tourstack__back story-item__icon-tourstack__back--2" aria-hidden="true" />
      <span className="story-item__icon-tourstack__back story-item__icon-tourstack__back--1" aria-hidden="true" />
      <span className="story-item__icon-tourwrap">
        {el}
        <span className="story-item__icon-tourwrap__flash" aria-hidden="true" />
      </span>
    </span>
  )

  if (!imgFailed && (story.channelIcon || story.artworkImage || portraitSrc)) {
    // Movie posters and book covers are both portrait (2:3). Tour covers are
    // landscape (VoiceMap art), so they get their own wide thumbnail.
    const isPortrait = portraitSrc && !story.channelIcon && !story.artworkImage && !isTour
    const isAlbum = story.artworkImage && !story.channelIcon
    const src = story.channelIcon
      ? squareAsset(story.channelIcon, 112)
      : story.artworkImage
        ? squareAsset(story.artworkImage, 256)
        : sizedAsset(portraitSrc, isTour ? 320 : 180)
    const className = isTour
      ? 'story-item__icon-tour'
      : isPortrait
        ? 'story-item__icon-poster' + (isBook ? ' story-item__icon-poster--book' : '')
        : isAlbum
          ? 'story-item__icon-album'
          : 'story-item__icon-' + shape
    const img = (
      <img
        className={className}
        src={src}
        alt={story.channelName || story.title}
        onError={() => setImgFailed(true)}
      />
    )
    if (isTour) return wrapTour(img)
    if (isPortrait) {
      if (isBook) return wrapBook(img)
      if (isMovieTV) return wrapCase(img)
      return img
    }
    if (isAlbum && isMusic) return wrapRecord(img)
    if (isPodcast) return wrapViz(img)
    if (shape === 'video') return wrapVideo(img)
    return img
  }
  // Tours with no cover fall back to a wide placeholder with the tour glyph.
  if (isTour) return (
    <div className="story-item__icon-tour story-item__icon-tour--placeholder">
      <span className="story-item__icon--placeholder-glyph" aria-label="Audio tour">{TYPE_ICONS.audiotour}</span>
    </div>
  )
  // Book/movie/TV covers render portrait (2:3); their placeholders should match.
  const isPortraitType = isBook || t === 'movie' || t === 'tv'
  // Songs get the music-note glyph rather than a truncated word — "SON" read as
  // an abbreviation of nothing. Everything else keeps its short text label.
  const glyphKey = isMusic ? 'music' : isBook ? 'book' : t === 'movie' ? 'movie' : null
  const placeholderLabel = glyphKey
    ? <span className="story-item__icon--placeholder-glyph" aria-label={label}>{TYPE_ICONS[glyphKey]}</span>
    : t === 'tv' ? 'TV' : label.slice(0,3).toUpperCase()
  const placeholder = (
    <div
      className={'story-item__icon--placeholder' + (isPortraitType ? ' story-item__icon--placeholder-poster' : '') + (isBook ? ' story-item__icon-poster--book' : '')}
      style={isPortraitType ? undefined : {borderRadius: shape === 'video' ? '50%' : '14px'}}
    >
      {placeholderLabel}
    </div>
  )
  if (isBook) return wrapBook(placeholder)
  if (isMovieTV) return wrapCase(placeholder)
  if (isPodcast) return wrapViz(placeholder)
  if (shape === 'video') return wrapVideo(placeholder)
  return placeholder
}

function StoryModal({ story, onClose, onOpenMedia, omdbData, bookData, onOpenStory, omdbCache, bookCache, saveItem }) {
  if (!story) return null
  if (story.mediaType === 'landmark') {
    return (
      <div className="story-modal-overlay" onClick={onClose}>
        <div className={'story-modal story-modal--landmark' + (story.landmark?.photo ? ' story-modal--landmark-photo' : '')} onClick={e => e.stopPropagation()}>
          <div className="story-modal__close-pin">
            <button className="story-modal__close" onClick={onClose}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/></svg>
            </button>
          </div>
          <LandmarkDetail story={story} onOpenStory={onOpenStory} omdbCache={omdbCache} bookCache={bookCache} saveItem={saveItem} />
        </div>
      </div>
    )
  }
  if (story.mediaType === 'event') {
    return (
      <div className="story-modal-overlay" onClick={onClose}>
        <div className="story-modal story-modal--event" onClick={e => e.stopPropagation()}>
          <div className="story-modal__close-pin">
            <button className="story-modal__close" onClick={onClose}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/></svg>
            </button>
          </div>
          <EventDetail story={story} />
        </div>
      </div>
    )
  }
  const label = mediaTypeLabel(story.mediaType)
  const duration = formatDuration(story.minutes, story.seconds)
  const isBook = story.mediaType?.toLowerCase() === 'book'
  const bookRating = isBook ? story.goodreadsRating : null
  const effectiveRating = story.qualityRating || imdbToQualityRating(omdbData?.rating)
  const qualityLabel = QUALITY_LABELS[effectiveRating] || null
  const url = cleanWatchUrl(story.mediaUrl || story.secondaryUrl || null)
  const t = story.mediaType?.toLowerCase()
  const isMovieOrTV = t === 'movie' || t === 'tv'
  const isTour = t === 'audiotour'
  const isVideo = t === 'video' || t === 'movie' || t === 'tv'
  const hasMedia = url && (isVideo || t === 'podcast' || t === 'audiotour')
  const btnLabel = (t === 'movie' || t === 'tv') ? movieBtnLabel(url) : t === 'audiotour' ? 'Listen to the audio tour' : t === 'podcast' ? 'Listen to the episode' : 'Watch the video'
  return (
    <div className="story-modal-overlay" onClick={onClose}>
      <div className="story-modal" onClick={e => e.stopPropagation()}>
        <div className="story-modal__close-pin">
          <button className="story-modal__close" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round"/></svg>
          </button>
        </div>
        <BackToLandmark story={story} onOpen={onOpenStory} />
        <div className="story-modal__header">
          <SaveButton item={saveItem} className="story-modal__save" />
          <StoryIcon story={story} omdbData={omdbData} bookData={bookData} />
          <div className="story-modal__header-text">
            <div className="story-modal__type">
              {label}
              {story.releaseYear && t !== 'music' && t !== 'book' && <span className="story-modal__year"> · {formatYear(story.releaseYear)}</span>}
              {story.season && story.episode && <span className="story-modal__year"> · S{story.season} E{story.episode}</span>}
            </div>
            {story.creatorName && <div className="story-modal__channel">{t === 'movie' || t === 'tv' ? 'Directed by' : 'By'} {story.creatorName}</div>}
            {story.channelName && <div className="story-modal__channel">from {story.channelName}</div>}
            {!isMovieOrTV && omdbData?.rating && (
              <div className="story-modal__imdb">
                <svg viewBox="0 0 24 24" fill="#f5c518" width="14" height="14"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                <span className="story-modal__imdb-label">IMDb rating</span>
                {omdbData.rating}<span className="story-modal__imdb-max">/10</span>
              </div>
            )}
          </div>
        </div>
        <h2 className="story-modal__title">{story.title}</h2>
        <StoryDetails story={story} omdbData={omdbData} onOpenMedia={onOpenMedia} />
      </div>
    </div>
  )
}

// A small "Report a problem" link under a story, opening a short form that
// goes to Netlify Forms (see the hidden form in index.html). Without a story
// (the About page) it's a general report, sent through the same form.
function ReportProblem({ story = null, label = 'Report a problem with this story' }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState('idle') // idle | sending | sent | error
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState('')
  if (!open) return <button type="button" className="report-link" onClick={() => setOpen(true)}>{label}</button>
  if (state === 'sent') return <p className="report-done">Thanks — that’s been sent.</p>
  const send = async e => {
    e.preventDefault()
    if (!message.trim()) return
    setState('sending')
    // Field names must match the hidden form in index.html. They're kept
    // distinct because Netlify's emails label fields by a tidied-up name
    // ("story" and "story-id" both came out as "Story").
    const body = new URLSearchParams({
      'form-name': 'story-feedback',
      title: story ? story.title || '' : 'General report (About page)',
      type: story?.mediaType || '',
      city: story ? location.pathname.split('/')[1] || '' : '',
      page: location.href,
      contentful: story ? `https://app.contentful.com/spaces/yl6xhrcd616q/entries/${story.id}` : '',
      message,
      email,
    })
    try {
      // From the iOS app the form goes to the website; the browser can't read
      // that response, so a sent request counts as sent.
      const r = await fetch(remote('/'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(), ...(IS_NATIVE ? { mode: 'no-cors' } : {}) })
      setState(IS_NATIVE || r.ok ? 'sent' : 'error')
    } catch { setState('error') }
  }
  return (
    <form className="report-form" onSubmit={send}>
      <label className="report-form__label">What’s wrong? A broken link, a mistake, a wrong place…
        <textarea value={message} onChange={e => setMessage(e.target.value)} rows={3} required />
      </label>
      <label className="report-form__label">Your email, if you’d like a reply (optional)
        <input type="email" value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <div className="report-form__row">
        <button type="submit" className="report-form__send" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send'}</button>
        <button type="button" className="report-form__cancel" onClick={() => setOpen(false)}>Cancel</button>
        {state === 'error' && <span className="report-form__error">That didn’t send. Please try again.</span>}
      </div>
    </form>
  )
}

// The body of a story — why it's worth your time, its facts and the buttons
// to watch, listen or read. Shared by the story pop-up and the inline story
// rows in a thread.
function StoryDetails({ story, omdbData, onOpenMedia }) {
  const label = mediaTypeLabel(story.mediaType)
  const duration = formatDuration(story.minutes, story.seconds)
  const isBook = story.mediaType?.toLowerCase() === 'book'
  const bookRating = isBook ? story.goodreadsRating : null
  const effectiveRating = story.qualityRating || imdbToQualityRating(omdbData?.rating)
  const qualityLabel = QUALITY_LABELS[effectiveRating] || null
  const url = cleanWatchUrl(story.mediaUrl || story.secondaryUrl || null)
  const t = story.mediaType?.toLowerCase()
  const isMovieOrTV = t === 'movie' || t === 'tv'
  const isTour = t === 'audiotour'
  const isVideo = t === 'video' || t === 'movie' || t === 'tv'
  const hasMedia = url && (isVideo || t === 'podcast' || t === 'audiotour')
  const btnLabel = (t === 'movie' || t === 'tv') ? movieBtnLabel(url) : t === 'audiotour' ? 'Listen to the audio tour' : t === 'podcast' ? 'Listen to the episode' : 'Watch the video'
  return (
    <>
        {story.description && (
          <>
            <div className="story-modal__why">
              {isVideo ? 'Why watch?' : t === 'audiotour' ? 'Why walk it?' : t === 'book' ? 'Why read?' : 'Why listen?'}
            </div>
            <p className="story-modal__desc">{story.description}</p>
          </>
        )}
        <RyanTake take={STORY_TAKES[story.id]} />
        <div className="story-modal__meta">
          {isMovieOrTV ? (
            omdbData?.rating && (
              <div className="story-modal__imdb">
                <svg viewBox="0 0 24 24" fill="#f5c518" width="14" height="14"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                <span className="story-modal__imdb-label">IMDb rating</span>
                {omdbData.rating}<span className="story-modal__imdb-max">/10</span>
              </div>
            )
          ) : bookRating ? (
            <div className="story-modal__imdb">
              <svg viewBox="0 0 24 24" fill="#f5c518" width="14" height="14"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
              <span className="story-modal__imdb-label">Goodreads rating</span>
              {formatGoodreads(bookRating)}<span className="story-modal__imdb-max">/5</span>
            </div>
          ) : isTour ? (
            <TourRating story={story} />
          ) : isBook ? null : (
            <>
              <QualityStars rating={effectiveRating} />
              {qualityLabel && <span className="story-modal__quality-label">{qualityLabel}</span>}
            </>
          )}
          <MetaFacts story={story} />
          <PlaceName name={story.locationName} />
          <ThreadLinks ids={[story.id]} />
        </div>
        {t === 'music' ? (
          (() => {
            const { spotify, apple } = musicLinks(story)
            if (!spotify && !apple) return null
            return (
              <div className="story-modal__btn-row">
                {spotify && (
                  <a href={spotify} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--spotify">
                    {SPOTIFY_ICON}
                    Listen on Spotify
                  </a>
                )}
                {apple && (
                  <a href={apple} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--apple">
                    {APPLE_ICON}
                    Listen on Apple Music
                  </a>
                )}
              </div>
            )
          })()
        ) : t === 'book' ? (
          (() => {
            const { goodreads, bookshop } = bookLinks(story)
            if (!goodreads && !bookshop) return null
            return (
              <div className="story-modal__btn-row">
                {goodreads && (
                  <a href={goodreads} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--goodreads">
                    {GOODREADS_ICON}
                    View on Goodreads
                  </a>
                )}
                {bookshop && (
                  <a href={bookshop} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--bookshop">
                    {BOOKSHOP_ICON}
                    Buy on Bookshop.org
                  </a>
                )}
              </div>
            )
          })()
        ) : isMovieOrTV ? (
          <MovieButtons story={story} />
        ) : t === 'podcast' ? (
          (() => {
            const links = podcastLinks(story)
            // One branded button per recognized streaming app (Spotify, Apple
            // Podcasts, Overcast) — two buttons when we have both links.
            if (links.length) {
              return (
                <div className="story-modal__btn-row">
                  {links.map(l => (
                    <a key={l.key} href={l.url} target="_blank" rel="noreferrer" className={'story-modal__btn ' + l.cls}>
                      {l.icon}
                      {l.label}
                    </a>
                  ))}
                </div>
              )
            }
            // No recognized host — keep a single generic listen button.
            return url ? (
              <div className="story-modal__btn-row">
                <a href={url} target="_blank" rel="noreferrer" className="story-modal__btn">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="story-modal__btn-icon"><path d="M3 18v-6a9 9 0 0118 0v6"/><path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z"/></svg>
                  Listen to the episode
                </a>
              </div>
            ) : null
          })()
        ) : isTour ? (
          url && (
            <div className="story-modal__btn-row">
              <a href={url} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--voicemap">
                {VOICEMAP_ICON}
                Get the tour on VoiceMap
              </a>
            </div>
          )
        ) : hasMedia && (
          t === 'video' ? (
            <button className="story-modal__btn" onClick={() => onOpenMedia(story)}>
              <svg viewBox="0 0 24 24" fill="currentColor" className="story-modal__btn-icon"><polygon points="5,3 19,12 5,21"/></svg>
              {btnLabel}
            </button>
          ) : (
            <a href={url} target="_blank" rel="noreferrer" className="story-modal__btn">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="story-modal__btn-icon"><path d="M3 18v-6a9 9 0 0118 0v6"/><path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z"/></svg>
              {btnLabel}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="story-modal__btn-icon"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </a>
          )
        )}
      <ReportProblem story={story} />
      <StoryArtwork storyId={story.id} />
    </>
  )
}

// A story inside a thread: its usual row, which opens in place to show the
// story's details instead of a pop-up. Videos still play in the media viewer.
function ThreadStory({ story, open, onToggle, onOpenMedia, omdbData, bookData }) {
  return (
    <div className={'thread-story-row' + (open ? ' is-open' : '')}>
      <div aria-expanded={open}>
        <StoryItem story={story} onSelect={() => onToggle(story.id)} omdbData={omdbData} bookData={bookData} />
      </div>
      {open && (
        <div className="thread-story-row__detail">
          <StoryDetails story={story} omdbData={omdbData} onOpenMedia={onOpenMedia} />
        </div>
      )}
    </div>
  )
}

function StoryItem({ story, onSelect, omdbData, bookData }) {
  const duration = formatDuration(story.minutes, story.seconds)
  const label = mediaTypeLabel(story.mediaType)
  const t = (story.mediaType || '').toLowerCase()
  const isMovieOrTV = t === 'movie' || t === 'tv'
  const isBook = t === 'book'
  const isTour = t === 'audiotour'
  const bookRating = isBook ? story.goodreadsRating : null
  const effectiveRating = story.qualityRating || imdbToQualityRating(omdbData?.rating)
  return (
    <div className="story-item" onClick={() => onSelect(story)} style={{cursor: 'pointer'}}>
      <StoryIcon story={story} omdbData={omdbData} bookData={bookData} />
      <div className="story-item__body">
        <div className={'story-item__title' + (isTour ? ' story-item__title--tour' : '')}>{(() => {
          // Original-language title on its own line, lighter — the same
          // treatment the food rows give a dish's local name.
          const i = isMovieOrTV ? story.title.indexOf(' (') : -1
          return i === -1 ? story.title : <>{story.title.slice(0, i)}<br /><span className="story-item__title-local">{story.title.slice(i + 1)}</span></>
        })()}</div>
        {/* Line 1: what it is and who made it. */}
        <div className="story-item__meta">
          <span className="story-item__type">{label}</span>
          {isMovieOrTV && story.releaseYear && <span className="story-item__source">{formatYear(story.releaseYear)}</span>}
          {story.creatorName && !isMovieOrTV && <span className="story-item__source">by {story.creatorName}</span>}
          {story.channelName && <span className="story-item__source">from {story.channelName}</span>}
        </div>
        {/* Line 2: rating plus year / genre / duration (or tour distance and
            price) as grey icon items -- the same styling as the story modal. */}
        <div className="story-item__meta story-item__facts">
          {isMovieOrTV ? (
            omdbData?.rating && (
              <div className="story-item__imdb">
                <svg viewBox="0 0 24 24" width="12" height="12"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                <span className="story-item__imdb-label">IMDb</span>
                {omdbData.rating}<span className="story-item__imdb-max">/10</span>
              </div>
            )
          ) : isBook ? (
            bookRating && (
              <div className="story-item__imdb">
                <svg viewBox="0 0 24 24" width="12" height="12"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                <span className="story-item__imdb-label">Goodreads</span>
                {formatGoodreads(bookRating)}<span className="story-item__imdb-max">/5</span>
              </div>
            )
          ) : isTour ? (
            <TourRating story={story} compact />
          ) : (
            <QualityStars rating={effectiveRating} />
          )}
          <MetaFacts story={story} />
        </div>
      </div>
    </div>
  )
}

// Crossfades the hero when switching cities: the incoming image is preloaded,
// and the whole card (image + name) only swaps once it's ready, so you never
// see a new city's name over the previous city's photo.
// Hero image that stays hidden until fully decoded, then fades in — so a cold
// load shows a clean fade rather than the image painting in top-to-bottom. The
// ref check covers already-cached images (onLoad may not fire for those), which
// keeps city-to-city crossfades instant.
function HeroImg({ src, alt }) {
  const [loaded, setLoaded] = useState(false)
  return (
    <img
      className={'city-hero__img' + (loaded ? ' is-loaded' : '')}
      src={src}
      alt={alt}
      onLoad={() => setLoaded(true)}
      ref={el => { if (el && el.complete) setLoaded(true) }}
    />
  )
}

function CityHero({ city }) {
  const targetSrc = city.heroLarge || (city.heroImage ? city.heroImage + '?w=840&h=560&fit=fill' : null)
  const [layers, setLayers] = useState([{ key: city.id, src: targetSrc, name: city.name, country: city.country }])

  useEffect(() => {
    const top = layers[layers.length - 1]
    if (top && top.key === city.id) return
    const next = { key: city.id, src: targetSrc, name: city.name, country: city.country }
    if (!targetSrc) { setLayers([next]); return }
    let cancelled = false
    const img = new Image()
    const reveal = () => { if (!cancelled) setLayers(prev => [prev[prev.length - 1], next]) }
    img.onload = reveal
    img.onerror = reveal
    img.src = targetSrc
    return () => { cancelled = true }
  }, [city.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const dropOld = () => setLayers(prev => prev.slice(-1))

  return (
    <div className="city-hero">
      {layers.map((L, i) => {
        const entering = i === layers.length - 1 && layers.length > 1
        return (
          <div
            key={L.key}
            className={'city-hero__layer' + (entering ? ' city-hero__layer--enter' : '')}
            onAnimationEnd={entering ? dropOld : undefined}
          >
            {L.src
              ? <HeroImg src={L.src} alt={L.name} />
              : <div className="city-hero__img" style={{ background: 'var(--border)' }} />
            }
            <div className="city-hero__overlay" />
          </div>
        )
      })}
      {/* One name overlay for the current city — kept out of the crossfading
          layers so two city names never overlap mid-transition. */}
      <div className="city-hero__text">
        <div className="city-hero__name">{city.name}</div>
        <div className="city-hero__country">{city.country}</div>
      </div>
      <SaveButton item={cityItem(city)} variant="glass" className="city-hero__save" />
    </div>
  )
}

export default function App() {
  // The About tab: built in, then replaced in the app by the website's current
  // /about.json, so FAQ edits reach the app without an app update.
  const [aboutSections, setAboutSections] = useState(ABOUT)
  useEffect(() => {
    if (!IS_NATIVE) return
    fetch(remote('/about.json'), { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null))
      .then(d => { if (Array.isArray(d?.sections) && d.sections.length) setAboutSections(d.sections) })
      .catch(() => {})
  }, [])

  const [cities, setCities] = useState([])
  const [selectedCity, setSelectedCity] = useState(null)
  const [stories, setStories] = useState([])
  const [storiesLoading, setStoriesLoading] = useState(false)
  const cityReqRef = useRef(0)
  const [foods, setFoods] = useState([])
  const [foodsLoading, setFoodsLoading] = useState(false)
  const [words, setWords] = useState([])
  const [wordsLoading, setWordsLoading] = useState(false)
  const [loading, setLoading] = useState(true)
  const [activeFilter, setActiveFilter] = useState('All')
  const [eventGroup, setEventGroup] = useState('All') // Events secondary nav: 'All' | 'Music' | 'Art' | …
  const [sortMode, setSortMode] = useState('rating') // 'rating' | 'date' — Books/Movies sort toggle
  const [detailView, setDetailView] = useState('overview')
  // Phones: the map is a full-screen layer opened from the city page.
  const [mobileMapOpen, setMobileMapOpen] = useState(false)
  useEffect(() => { if (!selectedCity) setMobileMapOpen(false) }, [selectedCity])

  const [mobileView, setMobileView] = useState('list')
  const [selectedStory, setSelectedStory] = useState(null)
  // Cross-city threads (/threads/<slug>). On desktop a thread fills the space
  // right of the list column, like a city; on phones it's a full-screen page.
  const [openThreadSlug, setOpenThreadSlug] = useState(() => (window.location.pathname.match(/^\/threads\/([^/]+)/) || [])[1] || null)
  const [threadStory, setThreadStory] = useState(null) // id of the story opened in place
  const threadReturnPath = useRef('/')
  const [threadStart, setThreadStart] = useState(null)
  // Left column: the list of cities or the list of threads.
  const [leftTab, setLeftTab] = useState(() => /^\/threads(\/|$)/.test(window.location.pathname) ? 'threads' : window.location.pathname === '/about' ? 'about' : (ACCOUNTS_ON && window.location.pathname === '/account') ? 'account' : 'cities')
  const openThread = useCallback((slug, chapter = null) => {
    if (!window.location.pathname.startsWith('/threads/')) threadReturnPath.current = window.location.pathname
    if (!ALL_THREADS.some(t => t.slug === slug && t.kind === 'City')) setLeftTab('threads')
    setThreadStory(null); setSelectedStory(null)
    setThreadStart(chapter)
    setOpenThreadSlug(slug)
    window.history.pushState({}, '', '/threads/' + slug)
  }, [])
  const closeThread = useCallback(() => {
    setOpenThreadSlug(null); setThreadStory(null)
    window.history.pushState({}, '', threadReturnPath.current || '/')
  }, [])
  useEffect(() => {
    const onPop = () => { const m = window.location.pathname.match(/^\/threads(?:\/([^/]+))?\/?$/); if (m && !ALL_THREADS.some(t => t.slug === m[1] && t.kind === 'City')) setLeftTab('threads'); setOpenThreadSlug((window.location.pathname.match(/^\/threads\/([^/]+)/) || [])[1] || null); setThreadStory(null) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const openThreadData = ALL_THREADS.find(t => t.slug === openThreadSlug) || null
  // Threads list: hovering a thread previews its route on the map. A short
  // delay keeps the map from flickering while the pointer sweeps down the list.
  const [hoverThread, setHoverThread] = useState(null)
  const hoverTimerRef = useRef(null)
  const canHover = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(hover: hover) and (pointer: fine)').matches, [])
  const previewThread = t => { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = setTimeout(() => setHoverThread(t), t ? 90 : 140) }
  const threadsMapMode = leftTab === 'threads' && !openThreadSlug
  // Threads list: hovering a city's dot on the map highlights its threads;
  // clicking it filters the list to them (cleared from the chip or the dot).
  const [hoverCity, setHoverCity] = useState(null)
  const [threadCity, setThreadCity] = useState(null)
  useEffect(() => { if (leftTab !== 'threads') { setThreadCity(null); setHoverCity(null) } }, [leftTab])
  // Threads view: the web of threads out of the selected city, as links to
  // every other city those threads pass through, weighted by how many.
  const threadWeb = useMemo(() => {
    if (!threadCity) return null
    const counts = {}
    for (const t of THREADS) {
      const set = THREAD_CITIES[t.slug]
      if (!set.has(threadCity)) continue
      for (const name of set) if (name !== threadCity) counts[name] = (counts[name] || 0) + 1
    }
    return { city: threadCity, links: Object.entries(counts).map(([name, n]) => ({ name, n })) }
  }, [threadCity])
  const threadGroups = threadCity
    ? THREAD_GROUPS.map(([k, list]) => [k, list.filter(t => THREAD_CITIES[t.slug].has(threadCity))]).filter(([, l]) => l.length)
    : THREAD_GROUPS
  // Signed in: saved cities and threads also appear in a Saved group at the
  // top of their lists, in the lists' own order.
  const account = useAccount()
  const savedCities = account?.user ? cities.filter(c => account.saved['city:' + c.id]).sort((a, b) => a.name.localeCompare(b.name)) : []
  const savedThreads = account?.user ? threadGroups.flatMap(([, l]) => l).filter(t => account.saved['thread:' + t.slug]) : []
  // Offline: a quiet note, since maps, photos, and audio come from the web.
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  // Saving a city scrolls the city list back to the top, where it now sits
  // in the Saved group, and briefly highlights it there.
  const cityListRef = useRef(null)
  const [justSavedCity, setJustSavedCity] = useState(null)
  useEffect(() => {
    const key = account?.lastSaved?.key
    if (!key?.startsWith('city:')) return
    cityListRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
    setJustSavedCity(key.slice(5))
    const t = setTimeout(() => setJustSavedCity(null), 1800)
    return () => clearTimeout(t)
  }, [account?.lastSaved])
  const threadCtx = useMemo(() => ({ open: openThread, current: openThreadSlug }), [openThread, openThreadSlug])
  const [mediaStory, setMediaStory] = useState(null)
  // Weekly OMDb snapshot (scripts/snapshot-omdb.mjs); only ids it lacks are
  // fetched live.
  const [omdbCache, setOmdbCache] = useState(omdbSnapshot)
  const [bookCache, setBookCache] = useState({})
  const modalAnchorRef = useRef(null)

  // iOS PWA: force app to fill the physical screen height. Only when installed
  // to the home screen — in a normal mobile browser the toolbars cover part of
  // the screen, so screen.height pushed the bottom of every list out of reach
  // (you had to over-pull to see it). There we leave it to 100dvh.
  useEffect(() => {
    const standalone = window.navigator.standalone === true ||
      window.matchMedia?.('(display-mode: standalone)').matches
    if (!standalone) return
    // Superseded by 100lvh sizing in App.css (measured to equal the full screen
    // in the home-screen app); kept as a no-op so the standalone check stays.
    return
  }, [])

  // Phones: Safari colours the status-bar strip and the area behind its
  // floating toolbar from the page background (and theme-color), and the
  // home-screen app shows it at the screen edges. Match it to whatever screen
  // is showing so those edges blend in: cream for the city list, deep blue for
  // a city's overview, light blue for a section list, white for a detail panel.
  useEffect(() => {
    const color = selectedStory || mobileMapOpen ? '#FFFFFF'
      : mobileView !== 'detail' || !selectedCity ? '#F7F4EF'
      : detailView === 'overview' ? '#0E2560'
      : '#EFF6FF'
    document.documentElement.style.backgroundColor = color
    document.documentElement.style.setProperty('--edge-color', color)
    document.body.style.backgroundColor = color
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  }, [selectedStory, mobileMapOpen, mobileView, selectedCity, detailView])

  const omdbData = selectedStory?.imdbId ? (omdbCache[selectedStory.imdbId] ?? null) : null
  const bookData = selectedStory?.isbn ? (bookCache[selectedStory.isbn] ?? null) : null

  const closeStoryWithFade = useCallback(() => {
    if (modalAnchorRef.current) {
      modalAnchorRef.current.style.transition = 'opacity 0.2s ease'
      modalAnchorRef.current.style.opacity = '0'
    }
    clearTimeout(fadeTimerRef.current)
    fadeTimerRef.current = setTimeout(() => setSelectedStory(null), 200)
  }, [])
  // Opens a story straight after a city switch: cancels the switch's pending
  // fade-out, which would otherwise close it again (or leave it invisible).
  const fadeTimerRef = useRef(null)
  const openStoryNow = useCallback(s => {
    clearTimeout(fadeTimerRef.current)
    if (modalAnchorRef.current) { modalAnchorRef.current.style.transition = ''; modalAnchorRef.current.style.opacity = '' }
    setSelectedStory(s)
  }, [])

  const selectCity = useCallback(async (city, pushUrl = true) => {
    closeStoryWithFade()
    setOpenThreadSlug(null); setThreadStory(null); setLeftTab('cities')
    setSelectedCity(city)
    setActiveFilter('All')
    setDetailView('overview')
    setMobileView('detail')
    // Each open gets a number. A slow load from a city opened earlier (tapped,
    // then left for another) is dropped instead of overwriting this one or
    // switching its spinner off.
    const req = ++cityReqRef.current
    const current = () => req === cityReqRef.current
    setStories([])
    setStoriesLoading(true)
    if (pushUrl) window.history.pushState({}, '', '/' + slugify(city.name))
    // Food loads alongside the stories rather than inside their try/catch, so a
    // failure on either side can't blank out the other.
    setFoods([])
    setFoodsLoading(true)
    fetchFoodsForCity(city.id, city.name)
      .then(d => { if (current()) setFoods(d) })
      .catch(err => { console.error('Failed to fetch food:', err); if (current()) setFoods([]) })
      .finally(() => { if (current()) setFoodsLoading(false) })
    // Words (the phrasebook) load alongside food, same pattern.
    setWords([])
    setWordsLoading(true)
    fetchWordsForCity(city.name)
      .then(d => { if (current()) setWords(d) })
      .catch(err => { console.error('Failed to fetch words:', err); if (current()) setWords([]) })
      .finally(() => { if (current()) setWordsLoading(false) })
    try {
      const data = await fetchStoriesForCity(city.id)
      if (!current()) return
      setStories(data)
      data.filter(s => s.imdbId && !omdbSnapshot[s.imdbId]).forEach(s => {
        fetchOmdbData(s.imdbId).then(omdb => {
          if (omdb) setOmdbCache(prev => ({ ...prev, [s.imdbId]: omdb }))
        })
      })
      // Only ask Open Library for a cover we don't already have from somewhere
      // better. A mirrored or manually-set cover means never touching them.
      data.filter(s => s.isbn && !s.bookCoverUrl && !s.coverAsset && !s.coverImageUrl).forEach(s => {
        fetchBook(s.isbn).then(book => {
          if (book) setBookCache(prev => ({ ...prev, [s.isbn]: book }))
        })
      })
      return data
    } catch (err) {
      console.error('Failed to fetch stories:', err)
      if (current()) setStories([])
    } finally {
      if (current()) setStoriesLoading(false)
    }
  }, [closeStoryWithFade])

  const goHome = useCallback(() => {
    cityReqRef.current++
    closeStoryWithFade()
    setOpenThreadSlug(null); setThreadStory(null)
    setSelectedCity(null)
    setStories([])
    setFoods([])
    setWords([])
    setDetailView('overview')
    setActiveFilter('All')
    setMobileView('list')
    window.history.pushState({}, '', '/')
  }, [closeStoryWithFade])

  // Tabs. Each has its own URL: / for Cities, /threads, and /about. Threads
  // and About close whatever city is open.
  const selectTab = useCallback(k => {
    const path = window.location.pathname
    if (k === 'cities') {
      // From Threads or About (or an open thread) back to the home URL; a city
      // that's already open stays open.
      if (/^\/(threads|about|account)(\/|$)/.test(path)) { goHome(); setMediaStory(null) }
    } else {
      const url = TAB_PATHS[k]
      if (path !== url) {
        // goHome pushes '/'; swap that entry for the tab's URL so Back returns
        // to wherever you were before.
        goHome(); setMediaStory(null)
        window.history.replaceState({}, '', url)
      }
    }
    setLeftTab(k)
  }, [goHome])

  // The phone tab bar: tapping Cities while a city is open goes back to the
  // list, the way tapping the current tab works in iOS apps.
  const selectBarTab = useCallback(k => {
    if (k === 'cities' && leftTab === 'cities' && selectedCityRef.current) { goHome(); setMediaStory(null); return }
    selectTab(k)
  }, [leftTab, selectTab, goHome])

  // Opens something from the Account tab's saved list. A story or landmark
  // opens its city first, then the item.
  // Account view on the map: what's saved, with places for each.
  const savedMap = useMemo(() => {
    if (!account?.user) return null
    const all = Object.values(account.saved)
    if (!all.length) return null
    const cityById = Object.fromEntries(cities.map(c => [c.id, c]))
    const savedCityList = all.filter(it => it.type === 'city').map(it => cityById[it.id]).filter(c => c?.coordinates)
    const items = all.filter(it => it.type === 'story' || it.type === 'landmark').map(it => {
      if (it.lat != null) return it
      const c = cityById[it.cityId]?.coordinates
      return c ? { ...it, lat: c.lat, lon: c.lon } : it
    })
    const routes = all.filter(it => it.type === 'thread').map(it => {
      const t = ALL_THREADS.find(x => x.slug === it.id)
      const coords = (t?.chapters || []).filter(ch => ch.lat != null).map(ch => [ch.lon, ch.lat])
      return coords.length ? { item: it, coords } : null
    }).filter(Boolean)
    return { cityNames: new Set(savedCityList.map(c => c.name)), cityCoords: savedCityList.map(c => [c.coordinates.lon, c.coordinates.lat]), items, routes }
  }, [account?.user, account?.saved, cities])
  const selectedSaveItem = selectedStory ? storyItem(selectedStory, selectedCity, mediaTypeLabel(selectedStory.mediaType)) : null
  const openSaved = useCallback(async it => {
    if (it.type === 'thread') { openThread(it.id); return }
    const city = cities.find(c => c.id === (it.type === 'city' ? it.id : it.cityId))
    if (!city) return
    const data = await selectCity(city)
    if (it.type === 'city' || !data) return
    const found = it.type === 'landmark'
      ? cityLandmarks(city.name, data).find(l => l.id === it.id)
      : data.find(s => s.id === it.id)
    if (found) openStoryNow(found)
  }, [cities, selectCity, openThread, openStoryNow])

  // In the iOS app, Apple's own tab bar replaces the web one (see
  // ios/App/App/CapacitorView.swift). It tells us when a tab is tapped; we tell
  // it which tab is showing and when to hide (threads, the full-screen map, an
  // open story). Without the plugin (the website, older app builds) nothing
  // happens here and the web tab bar stays.
  const nativeTabsRef = useRef(null)
  const selectBarTabRef = useRef(selectBarTab)
  selectBarTabRef.current = selectBarTab
  const leftTabRef = useRef(leftTab)
  leftTabRef.current = leftTab
  const barHidden = !!(openThreadData || mobileMapOpen || selectedStory)
  const barHiddenRef = useRef(barHidden)
  barHiddenRef.current = barHidden
  useEffect(() => {
    if (!IS_NATIVE) return
    let live = true, handle = null
    import('@capacitor/core').then(({ Capacitor, registerPlugin }) => {
      if (!live || !Capacitor.isPluginAvailable('TabBar')) return
      const tb = registerPlugin('TabBar')
      nativeTabsRef.current = tb
      document.documentElement.classList.add('has-native-tabs')
      Promise.resolve(tb.addListener('tabSelected', e => selectBarTabRef.current(e.tab))).then(h => { if (live) handle = h; else h?.remove?.() })
      tb.select({ tab: leftTabRef.current }).catch(() => {})
      tb.setHidden({ hidden: barHiddenRef.current }).catch(() => {})
    }).catch(() => {})
    return () => { live = false; handle?.remove?.() }
  }, [])
  useEffect(() => { nativeTabsRef.current?.select({ tab: leftTab }).catch(() => {}) }, [leftTab])
  useEffect(() => { nativeTabsRef.current?.setHidden({ hidden: barHidden }).catch(() => {}) }, [barHidden])

  // URL is /{city} at the overview and /{city}/{section} once a section is open.
  const selectedCityRef = useRef(null)
  selectedCityRef.current = selectedCity
  const sectionFilterBySlug = slug => slug ? FILTERS.slice(1).find(f => slugify(f.label) === slug) : null
  // Each section (and each city) opens scrolled to the top, not where the
  // last section was left.
  const storiesScrollRef = useRef(null)
  useLayoutEffect(() => { if (storiesScrollRef.current) storiesScrollRef.current.scrollTop = 0 }, [activeFilter, selectedCity?.id])
  const openSection = (label) => {
    setActiveFilter(label)
    setDetailView('stories')
    if (selectedCity) window.history.pushState({}, '', '/' + slugify(selectedCity.name) + '/' + slugify(label))
  }
  const closeSection = () => {
    closeStoryWithFade()
    setActiveFilter('All')
    setDetailView('overview')
    if (selectedCity) window.history.pushState({}, '', '/' + slugify(selectedCity.name))
  }

  useEffect(() => {
    fetchCities().then(async data => {
      setCities(data)
      setLoading(false)

      // Auto-select city (and section) from URL on initial load: /{city}/{section}
      const [citySlug, sectionSlug] = window.location.pathname.replace(/^\//, '').toLowerCase().split('/')
      if (citySlug) {
        const match = data.find(c => slugify(c.name) === citySlug)
        if (match) {
          selectCity(match, false) // URL is already correct — don't overwrite it
          const f = sectionFilterBySlug(sectionSlug)
          if (f) { setActiveFilter(f.label); setDetailView('stories') }
        }
      }

      // (This used to fetch every city's stories here to count them, about 40
      // Contentful calls per visit, but the counts were never shown. Removed to
      // stay well inside the free plan's 100,000 API calls a month.)
    }).catch(err => {
      console.error('Failed to fetch cities:', err)
      setLoading(false)
    })
  }, [])

  // Handle browser back/forward
  useEffect(() => {
    const onPopState = () => {
      const [citySlug, sectionSlug] = window.location.pathname.replace(/^\//, '').toLowerCase().split('/')
      const f = sectionFilterBySlug(sectionSlug)
      const applySection = () => {
        if (f) { setActiveFilter(f.label); setDetailView('stories') }
        else { setActiveFilter('All'); setDetailView('overview') }
      }
      if (citySlug === 'account' && ACCOUNTS_ON) {
        closeStoryWithFade(); setSelectedCity(null); setStories([]); setFoods([]); setWords([])
        setDetailView('overview'); setActiveFilter('All'); setMobileView('list'); setLeftTab('account'); return
      }
      if (citySlug === 'about') {
        closeStoryWithFade(); setSelectedCity(null); setStories([]); setFoods([]); setWords([])
        setDetailView('overview'); setActiveFilter('All'); setMobileView('list'); setLeftTab('about'); return
      }
      if (citySlug === 'threads') {
        // The thread itself (/threads/<slug>) is handled by the thread listener.
        closeStoryWithFade(); setSelectedCity(null); setStories([]); setFoods([]); setWords([])
        setDetailView('overview'); setActiveFilter('All'); setMobileView('list'); setLeftTab('threads'); return
      }
      if (!citySlug) {
        setLeftTab('cities')
        closeStoryWithFade(); setSelectedCity(null); setStories([]); setFoods([]); setWords([])
        setDetailView('overview'); setActiveFilter('All'); setMobileView('list'); return
      }
      // Same city, just a section change → don't re-fetch, only swap the view.
      const current = selectedCityRef.current
      if (current && slugify(current.name) === citySlug) { closeStoryWithFade(); applySection(); return }
      setCities(prev => {
        const match = prev.find(c => slugify(c.name) === citySlug)
        if (match) { selectCity(match, false); applySection() }
        return prev
      })
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [selectCity])

  // Nearest city first. Location is approximate (from the visitor's connection,
  // so no permission prompt) and only counts
  // when a city is within NEAR_KM; someone in Minneapolis keeps the usual order.
  const [visitorGeo, setVisitorGeo] = useState(null)
  // A real position, from the map's "where am I" button: kept for six hours
  // and preferred over the rough guess. The list never asks for location.
  const [devicePos, setDevicePos] = useState(() => {
    try { const p = JSON.parse(localStorage.getItem('lc-last-pos') || 'null'); return p && Date.now() - p.t < 6 * 3600e3 ? p : null } catch { return null }
  })
  useEffect(() => {
    const on = e => setDevicePos(e.detail)
    window.addEventListener('lc-position', on)
    return () => window.removeEventListener('lc-position', on)
  }, [])
  useEffect(() => {
    // GeoJS: free IP-to-city lookup, no key, no permission prompt. Only the
    // rough coordinates are used, and only in the browser.
    fetch('https://get.geojs.io/v1/ip/geo.json')
      .then(r => r.ok ? r.json() : null)
      .then(g => { const lat = parseFloat(g?.latitude), lon = parseFloat(g?.longitude); if (!isNaN(lat) && !isNaN(lon)) setVisitorGeo({ lat, lon }) })
      .catch(() => {})
  }, [])
  // Up to three cities within NEAR_KM, nearest first, for the Near you group.
  const nearbyCities = useMemo(() => {
    const here = devicePos || visitorGeo
    if (!here || !cities.length) return []
    const NEAR_KM = 250
    return cities
      .map(c => ({ c, d: c.coordinates?.lat == null ? Infinity : distanceKm(here.lat, here.lon, c.coordinates.lat, c.coordinates.lon) }))
      .filter(x => x.d <= NEAR_KM).sort((a, b) => a.d - b.d).slice(0, 3).map(x => x.c)
  }, [devicePos, visitorGeo, cities])
  // Strictly alphabetical; the nearest city is marked in place rather than
  // moved to the top (Ryan kept looking for it in its alphabetical spot).
  const orderedCities = useMemo(() => [...cities].sort((a, b) => a.name.localeCompare(b.name)), [cities])
  // City list order: alphabetical (default) or grouped by country. The choice
  // is remembered per browser.
  // The Alphabetical / By country toggle is hidden for now (Ryan, Nov 2026), so the
  // list is always alphabetical. Restore the .city-order row to bring it back.
  const [cityOrder, setCityOrderState] = useState('alpha')
  const setCityOrder = v => { setCityOrderState(v); try { localStorage.setItem('lc-city-order', v) } catch {} }
  const cityGroups = useMemo(() => {
    if (cityOrder !== 'country') return [{ country: null, cities: orderedCities }]
    const byCountry = {}
    for (const c of cities) (byCountry[c.country || ''] ||= []).push(c)
    return Object.keys(byCountry).sort((a, b) => a.localeCompare(b))
      .map(country => ({ country, cities: byCountry[country].sort((a, b) => a.name.localeCompare(b.name)) }))
  }, [cityOrder, cities, orderedCities])
  const currentFilter = FILTERS.find(f => f.label === activeFilter) || FILTERS[0]
  // Events (pilot) ride on the map alongside the stories: their pins are made
  // with everything else and only shown while the Events section is open.
  const cityEventStories = useMemo(() => selectedCity ? eventStories(selectedCity.name) : [], [selectedCity])
  const shownEventStories = useMemo(() => eventGroup === 'All' ? cityEventStories : cityEventStories.filter(s => eventGroupOf(s.event) === eventGroup), [cityEventStories, eventGroup])
  useEffect(() => { setEventGroup('All') }, [selectedCity])
  // Landmarks (pilot): stories inside a landmark carry its id, so the map can
  // fold them into the landmark's single pin until you zoom in close.
  const cityLandmarkStories = useMemo(() => selectedCity ? cityLandmarks(selectedCity.name, stories) : [], [selectedCity, stories])
  const landmarkOf = useMemo(() => {
    const m = {}
    cityLandmarkStories.forEach(l => l.landmark.members.forEach(s => { m[s.id] = l.id }))
    return m
  }, [cityLandmarkStories])
  const mapAllStories = useMemo(() => {
    const base = cityLandmarkStories.length ? stories.map(s => landmarkOf[s.id] ? { ...s, landmarkId: landmarkOf[s.id] } : s) : stories
    return [...base, ...cityEventStories, ...cityLandmarkStories]
  }, [stories, cityEventStories, cityLandmarkStories, landmarkOf])
  // Which landmark pins go with a set of visible stories: those with at least
  // one member in the set.
  const withLandmarks = list => {
    if (!cityLandmarkStories.length) return list
    const ids = new Set(list.map(s => s.id))
    return [...list, ...cityLandmarkStories.filter(l => l.landmark.members.some(m => ids.has(m.id)))]
  }
  const wordsAvailable = !!(selectedCity?.wordsPublished && words.length > 0)
  const availableFilters = FILTERS.slice(1).filter(f => !f.hidden && !f.threads).filter(f => f.threads ? threadsInCity(selectedCity?.name).length > 0 : f.landmarks ? cityLandmarkStories.length > 0 : f.events ? cityEventStories.length > 0 : f.words ? wordsAvailable : f.food ? foods.length > 0 : stories.some(s => f.types.includes((s.mediaType || '').toLowerCase())))

  // Tab title for the page in view, and a pageview for analytics.
  useEffect(() => {
    const base = 'Layered City'
    const t = ALL_THREADS.find(x => x.slug === openThreadSlug)
    document.title = t ? `${t.title} | ${base}`
      : selectedCity ? `${activeFilter && activeFilter !== 'All' ? activeFilter + ' in ' : ''}${selectedCity.name} | ${base}`
      : leftTab === 'about' ? `About | ${base}`
      : leftTab === 'account' ? `Account | ${base}`
      : leftTab === 'threads' ? `Threads | ${base}`
      : `${base} | The guidebook companion for curious travelers in Europe`
    trackPageview()
  }, [openThreadSlug, selectedCity, activeFilter, leftTab])

  const effectiveRatingForStory = useCallback((s) => {
    const t = (s.mediaType || '').toLowerCase()
    if (t === 'movie' || t === 'tv') return imdbToQualityRating(omdbCache[s.imdbId]?.rating) || 0
    if (t === 'book') return goodreadsToQualityRating(s.goodreadsRating) || 0
    if (t === 'audiotour') return tourToQualityRating(s.rating, s.numberOfRatings) || 0
    return s.qualityRating || 0
  }, [omdbCache])

  const isMusicFilter = currentFilter.types.length === 1 && currentFilter.types[0] === 'music'
  const isBooksFilter = currentFilter.label === 'Books'
  const isMoviesFilter = currentFilter.label === 'Movies'
  // A city's books are only worth a Rating sort once at least one is rated on
  // Goodreads; until then the toggle is hidden and books just sort by date.
  const cityHasRatedBook = useMemo(
    () => stories.some(s => (s.mediaType || '').toLowerCase() === 'book' && goodreadsToQualityRating(s.goodreadsRating) != null),
    [stories]
  )
  const showSortToggle = isMoviesFilter || (isBooksFilter && cityHasRatedBook)
  // Date sort is a flat chronological list; Rating sort keeps the tier
  // headings. Books with no ratings (no toggle) also render flat by date.
  const useFlatList = showSortToggle ? sortMode === 'date' : isBooksFilter

  // Both Books and Movies open on Rating (the tiered view). Unlike Music, a
  // book's publish date is a weak signal of what era it's about, so
  // chronological isn't the natural default. The choice sticks until you
  // switch sections; cities with no rated books have no toggle and fall back
  // to a date-sorted list regardless.
  useEffect(() => {
    setSortMode('rating')
  }, [activeFilter])

  const filteredStories = useMemo(() => {
    const list = stories.filter(s => currentFilter.types.includes((s.mediaType || '').toLowerCase()))
    const byDate = (a, b) => (parseInt(a.releaseYear) || 0) - (parseInt(b.releaseYear) || 0)
    // Within a tier, order by the true underlying score for the media type
    // (IMDb / Goodreads / VoiceMap), so e.g. a 4.7 tour sits above a 4.6.
    const decimalRating = (s) => {
      const t = (s.mediaType || '').toLowerCase()
      if (t === 'movie' || t === 'tv') return parseFloat(omdbCache[s.imdbId]?.rating) || 0
      if (t === 'book') return parseFloat(s.goodreadsRating) || 0
      if (t === 'audiotour') return tourRatingScore(s.rating, s.numberOfRatings) || 0
      return s.qualityRating || 0
    }
    const byRating = (a, b) => {
      const tierDiff = effectiveRatingForStory(b) - effectiveRatingForStory(a)
      if (tierDiff !== 0) return tierDiff
      return decimalRating(b) - decimalRating(a)
    }
    // Music has no rating and always reads as a chronological list.
    if (isMusicFilter) return [...list].sort(byDate)
    if (isBooksFilter) {
      // Rating sort only when the toggle is shown and picked; otherwise date —
      // the default, and the only option in a city with no rated books yet.
      if (showSortToggle && sortMode === 'rating') return [...list].sort((a, b) => (b.goodreadsRating || 0) - (a.goodreadsRating || 0))
      return [...list].sort(byDate)
    }
    if (isMoviesFilter) return sortMode === 'date' ? [...list].sort(byDate) : [...list].sort(byRating)
    // TV, podcasts, etc. keep the rating order they've always used.
    return [...list].sort(byRating)
  }, [stories, currentFilter, sortMode, isMusicFilter, isBooksFilter, isMoviesFilter, showSortToggle, effectiveRatingForStory, omdbCache])

  // Memoised: a new array every render would make the map reset pin opacity
  // on every render, undoing the dimming around a selected pin.
  const mapStories = useMemo(() => detailView === 'overview' ? withLandmarks(stories)
    : currentFilter.events ? shownEventStories
    : currentFilter.landmarks ? [...cityLandmarkStories, ...cityLandmarkStories.flatMap(l => l.landmark.members)]
    : currentFilter.threads ? withLandmarks(stories)
    : withLandmarks(filteredStories),
  [detailView, stories, currentFilter, shownEventStories, cityLandmarkStories, filteredStories]) // eslint-disable-line react-hooks/exhaustive-deps

  // List ⇄ map on phones, borrowed from aliriehle.com's theme switch: the
  // browser snapshots the current screen, swaps in the other one, and reveals
  // it through a circle that grows out of the button you tapped until it
  // reaches the farthest corner. The old screen holds still underneath.
  const switchMobileMap = (open, e, alsoDo) => {
    const apply = () => flushSync(() => { setMobileMapOpen(open); alsoDo?.() })
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!document.startViewTransition || reduce || !e?.currentTarget) return apply()
    const r = e.currentTarget.getBoundingClientRect()
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    const root = document.documentElement.style
    root.setProperty('--tx', x + 'px')
    root.setProperty('--ty', y + 'px')
    root.setProperty('--tr', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px')
    // Opening grows the map out of the button; closing is the same move run
    // backwards: the map shrinks back into the button, uncovering the list.
    document.documentElement.dataset.vt = open ? 'open' : 'close'
    document.startViewTransition(apply).finished.finally(() => { delete document.documentElement.dataset.vt })
  }
  const openMobileMap = e => switchMobileMap(true, e)
  // Tapping the little map on a story opens the full map with the same
  // circle reveal, growing from the tap. The story steps aside (the map was
  // already flown to it), and "List" brings you back to that story.
  const mapReturnStoryRef = useRef(null)
  const openMapFromStory = e => {
    const story = selectedStory
    const pt = { currentTarget: { getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, width: 0, height: 0 }) } }
    switchMobileMap(true, pt, () => { mapReturnStoryRef.current = story; setSelectedStory(null) })
  }
  const closeMobileMap = e => {
    const back = mapReturnStoryRef.current
    mapReturnStoryRef.current = null
    switchMobileMap(false, e, back ? () => setSelectedStory(back) : undefined)
  }

  if (loading) {
    return (
      <div className="loading-screen">
        <img className="loading-screen__logo" src="/logo.png" alt="Layered City" />
        <p>Loading cities...</p>
      </div>
    )
  }

  return (
    <ThreadContext.Provider value={threadCtx}>
    <div className={"app" + (selectedCity ? ' app--city-selected' : '')}>
      <HomeScreenTip />
      <aside className={"panel-cities" + (mobileView === 'detail' ? ' panel-cities--hidden' : '')}>
        <div className="panel-cities__header">
          <div className="logo" onClick={goHome} style={{cursor:'pointer'}}>
            <img className="logo__img" src="/logo.png" alt="Layered City" />
            <div className="logo__text-block">
              <div className="logo__title">The guidebook companion for<br />curious travelers in Europe</div>
              <div className="logo__sub">Curated by Ryan Nee</div>
            </div>
          </div>
        </div>
        <div className="left-tabs" role="tablist">
          {/* Cities and Threads are the main sections, with labels; About and
              Account are icons at the right. */}
          {TABS.map(([k, label]) => {
            const main = k === 'cities' || k === 'threads'
            return (
              <button key={k} type="button" role="tab" aria-selected={leftTab === k} aria-label={main ? undefined : label} title={main ? undefined : label}
                className={'left-tabs__tab' + (main ? ' left-tabs__tab--main' : ' left-tabs__tab--icon') + (k === 'about' ? ' left-tabs__tab--first-icon' : '') + (leftTab === k ? ' is-active' : '')} onClick={() => selectTab(k)}>
                {main ? <>{TAB_ICONS[k]}<span>{label}</span></> : (k === 'about' ? INFO_ICON : k === 'account' ? <Avatar className="tab-avatar" fallback={TAB_ICONS[k]} /> : TAB_ICONS[k])}
              </button>
            )
          })}
        </div>
        <div className="panel-cities__scroll" key={leftTab} ref={cityListRef}>
          {leftTab === 'cities' && (<>
          {(() => {
            // Near you and Saved are shortcuts above the full list: a city is
            // in at most one of them (Near you wins, with a bookmark if saved),
            // and All cities always lists every city in its usual place.
            const nearIds = new Set(nearbyCities.map(c => c.id))
            const savedRest = savedCities.filter(c => !nearIds.has(c.id))
            const top = [
              ...(nearbyCities.length ? [{ country: 'Near you', cities: nearbyCities, top: true, key: 'near' }] : []),
              ...(savedRest.length ? [{ country: 'Saved', cities: savedRest, top: true, key: 'saved' }] : []),
            ]
            return [...top, ...cityGroups.map(g => (top.length && !g.country ? { ...g, country: 'All cities' } : g))]
          })().map(group => (<div className="sticky-group" key={group.key || group.country || 'all'}>
          {group.country && <div className={'city-group-heading' + (group.top ? ' city-group-heading--saved' : '')}>{group.country}</div>}
          {group.cities.map(city => (
            <div
              key={city.id}
              className={"city-item" + (selectedCity && selectedCity.id === city.id ? ' city-item--active' : '') + (group.top && justSavedCity === city.id ? ' city-item--just-saved' : '')}
              onClick={() => selectCity(city)}
            >
              <div className="city-item__thumb-wrap">
                {city.heroImage
                  ? <img className="city-item__thumb" src={city.heroThumb || city.heroImage + '?w=128&h=128&fit=fill'} alt={city.name} />
                  : <div className="city-item__thumb city-item__thumb--placeholder">?</div>
                }
              </div>
              <div className="city-item__info">
                <div className="city-item__name">{city.name}</div>
                <div className="city-item__country">{city.country}{group.key === 'near' && account?.saved?.['city:' + city.id] && <span className="city-item__saved-mark" aria-label="Saved"><svg viewBox="0 0 24 24" width="11" height="11" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z" fill="currentColor" /></svg></span>}</div>
              </div>
            </div>
          ))}
          </div>))}
          </>)}
          {leftTab === 'threads' && (<>
          {threadCity && (
            <div className="thread-filter">
              <span className="thread-filter__chip">Threads through {threadCity}
                <button type="button" className="thread-filter__clear" aria-label="Show all threads" onClick={() => setThreadCity(null)}>×</button>
              </span>
            </div>
          )}
          {[...(savedThreads.length ? [['Saved', savedThreads]] : []), ...threadGroups].map(([kind, list], gi) => (<div className="sticky-group" key={gi + kind}>
          <div className="story-group-heading">{kind}</div>
          {list.map(t => (
            <div key={t.slug} className={'city-item city-item--thread' + (openThreadSlug === t.slug ? ' city-item--active' : '') + (hoverCity && !THREAD_CITIES[t.slug].has(hoverCity) ? ' city-item--dimmed' : '')} onClick={() => { previewThread(null); openThread(t.slug) }}
              onMouseEnter={canHover ? () => previewThread(t) : undefined} onMouseLeave={canHover ? () => previewThread(null) : undefined}>
              <div className="city-item__thumb-wrap">
                {THREAD_PHOTOS[t.image]
                  ? <img className="city-item__thumb" src={threadThumb(t.image)} alt="" style={t.imagePos ? { objectPosition: t.imagePos } : undefined} />
                  : <div className="city-item__thumb city-item__thumb--placeholder" />}
              </div>
              <div className="city-item__info">
                <div className="city-item__name">{t.title}</div>
                <div className="city-item__country">{t.dates} · {new Set(t.chapters.map(c => c.city)).size} cities</div>
              </div>
            </div>
          ))}
          </div>))}
          </>)}
          {leftTab === 'account' && <AccountPage onOpen={openSaved} />}
          {leftTab === 'about' && (
            <div className="about">
              {/* No tip jar in the iOS app: Apple wants tips for a digital
                  product to go through in-app purchase. */}
              {TIP_URL && !IS_NATIVE && (
                <div className="about__tipbox">
                  <p>{TIP_TEXT}</p>
                  <a className="about__tip" href={TIP_URL} target="_blank" rel="noopener noreferrer">Leave a tip</a>
                </div>
              )}
              {aboutSections.map((sec, i) => (
                <section key={i} className="about__section">
                  {sec.heading && <h2 className="about__heading">{sec.heading}</h2>}
                  {sec.paragraphs.map((p, j) => <p key={j} className="about__p">{p.replace('{cities}', cities.length || 'dozens of')}</p>)}
                  {sec.report && <ReportProblem label="Report a problem" />}
                </section>
              ))}
              <div className="about__photos">
                {ABOUT_PHOTOS.slice().reverse().map(ph => (
                  <figure key={ph.src} className="about__photo-item">
                    <img className="about__photo" src={ph.src} alt={ph.alt} width={ph.w} height={ph.h} loading="lazy" />
                    <figcaption className="about__photo-cap">{ph.caption}<span>{ph.year ? `${ph.place} · ${ph.year}` : ph.place}</span></figcaption>
                  </figure>
                ))}
              </div>
              {/* Credits for the city photos at the top of each city page that
                  came from Wikimedia Commons (src/data/hero-credits.json). */}
              <section className="about__section about__credits">
                <h2 className="about__heading">Photo credits</h2>
                <p className="about__p">The photos at the top of each city page are by Ryan Nee or from Unsplash, except these, from Wikimedia Commons:</p>
                <ul className="about__credit-list">
                  {Object.entries(HERO_CREDITS)
                    .map(([slug, c]) => ({ c, name: cities.find(x => slugify(x.name) === slug)?.name || slug }))
                    .sort((x, y) => x.name.localeCompare(y.name))
                    .map(({ c, name }) => (
                      <li key={name}>
                        <span className="about__credit-city">{name}</span>{' '}
                        <a href={c.page} target="_blank" rel="noreferrer">{creditName(c.author)}{c.license ? ` · ${c.license}` : ''}</a>
                      </li>
                    ))}
                </ul>
              </section>
              <p className="about__legal">
                <a href="https://layeredcity.com/privacy" target="_blank" rel="noopener noreferrer">Privacy policy</a>
                <span aria-hidden="true"> · </span>
                <a href="https://layeredcity.com/support" target="_blank" rel="noopener noreferrer">Support</a>
              </p>
            </div>
          )}
        </div>
      </aside>

      <section className={"panel-detail" + (selectedCity ? ' panel-detail--open' : '')}>
        {mobileView === 'detail' && selectedCity && (
          <div className={'mobile-back' + (detailView === 'stories' ? ' mobile-back--section' : '')} onClick={() => {
            if (detailView === 'stories') { closeSection() }
            else goHome()
          }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            {detailView === 'stories' ? selectedCity.name : 'All cities'}
          </div>
        )}
        {selectedCity && (
          <div style={{display:'flex',flexDirection:'column',position:'absolute',top:0,left:0,right:0,bottom:0,overflow:'hidden'}}>
            <div className={"nav-slide-track" + (detailView === 'stories' ? ' nav-slide-track--stories' : '')}>
              <div className="nav-slide-panel">
                <CityOverview
                  landmarkCount={cityLandmarkStories.length}
                  city={selectedCity}
                  stories={stories}
                  storiesLoading={storiesLoading}
                  foods={foods}
                  foodsLoading={foodsLoading}
                  words={words}
                  wordsLoading={wordsLoading}
                  onSelectFilter={openSection}
                  onOpenThread={openThread}
                />
              </div>
              <div className="nav-slide-panel">
                <div className="overview-back" onClick={closeSection}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 18l-6-6 6-6"/></svg>
                  All categories
                </div>
                <div className="stories-header">
                  <div className="stories-header__title">{currentFilter.label}</div>
                  {currentFilter.events && eventsUpdated(selectedCity.name) && (
                    <div className="events-updated-note">Updated weekly<br />Last checked {eventsUpdated(selectedCity.name)}</div>
                  )}
                  {showSortToggle && filteredStories.length > 1 && (
                    <div className="sort-toggle" role="group" aria-label="Sort by">
                      <button
                        type="button"
                        className={'sort-toggle__opt' + (sortMode === 'rating' ? ' is-active' : '')}
                        aria-pressed={sortMode === 'rating'}
                        onClick={() => setSortMode('rating')}
                      >Rating</button>
                      <button
                        type="button"
                        className={'sort-toggle__opt' + (sortMode === 'date' ? ' is-active' : '')}
                        aria-pressed={sortMode === 'date'}
                        onClick={() => setSortMode('date')}
                      >Date</button>
                    </div>
                  )}
                  {isMusicFilter && selectedCity.musicPlaylistSpotify && filteredStories.length > 0 && (
                    <a
                      className="playlist-link"
                      href={selectedCity.musicPlaylistSpotify}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {cloneElement(SPOTIFY_ICON, { className: 'playlist-link__icon' })}
                      Listen to the {selectedCity.name} playlist
                    </a>
                  )}
                </div>
                <div className="stories-scroll" ref={storiesScrollRef}>
                  {currentFilter.words ? (
                    wordsLoading ? (
                      <div style={{padding:'40px',textAlign:'center',color:'var(--ink-light)',fontStyle:'italic',fontFamily:'var(--font-display)',fontSize:'17px'}}>Loading words...</div>
                    ) : !(selectedCity.wordsPublished && words.length) ? (
                      <div style={{padding:'40px',textAlign:'center',color:'var(--ink-xlight)',fontFamily:'var(--font-display)',fontStyle:'italic',fontSize:'17px'}}>
                        Layered City does not yet speak {selectedCity.name}.
                      </div>
                    ) : (
                      <WordsPanel city={selectedCity} words={words} />
                    )
                  ) : currentFilter.threads ? (
                    <>
                      {threadsInCity(selectedCity.name).map(({ t, chs }) => <CityThreadItem key={t.slug} t={t} chs={chs} onOpen={slug => openThread(slug)} />)}
                      <button type="button" className="city-threads__all" onClick={() => { const name = selectedCity.name; selectTab('threads'); setThreadCity(name) }}>
                        See these {threadsInCity(selectedCity.name).length} threads on the map
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 18l6-6-6-6"/></svg>
                      </button>
                    </>
                  ) : currentFilter.landmarks ? (
                    cityLandmarkStories.map(l => <LandmarkItem key={l.id} story={l} onSelect={setSelectedStory} />)
                  ) : currentFilter.events ? (
                    <EventsPanel city={selectedCity} stories={cityEventStories} group={eventGroup} onGroup={g => { closeStoryWithFade(); setEventGroup(g) }} onSelect={setSelectedStory} />
                  ) : currentFilter.food ? (
                    foodsLoading ? (
                      <div style={{padding:'40px',textAlign:'center',color:'var(--ink-light)',fontStyle:'italic',fontFamily:'var(--font-display)',fontSize:'17px'}}>Loading food...</div>
                    ) : foods.length === 0 ? (
                      <div style={{padding:'40px',textAlign:'center',color:'var(--ink-xlight)',fontFamily:'var(--font-display)',fontStyle:'italic',fontSize:'17px'}}>
                        Layered City does not yet have any dishes for {selectedCity.name}.
                      </div>
                    ) : (
                      foods.map(food => <FoodItem key={food.id} food={food} cityName={selectedCity.name} />)
                    )
                  ) : storiesLoading ? (
                    <div style={{padding:'40px',textAlign:'center',color:'var(--ink-light)',fontStyle:'italic',fontFamily:'var(--font-display)',fontSize:'17px'}}>Loading stories...</div>
                  ) : filteredStories.length === 0 ? (
                    <div style={{padding:'40px',textAlign:'center',color:'var(--ink-xlight)',fontFamily:'var(--font-display)',fontStyle:'italic',fontSize:'17px'}}>
                      Layered City does not yet have any {currentFilter.emptyLabel} about {selectedCity.name}.
                    </div>
                  ) : useFlatList ? (
                    filteredStories.map(story => (
                      <SwipeSave key={story.id} item={storyItem(story, selectedCity, mediaTypeLabel(story.mediaType))}><StoryItem story={story} onSelect={setSelectedStory} omdbData={omdbCache[story.imdbId]} bookData={bookCache[story.isbn]} /></SwipeSave>
                    ))
                  ) : (
                    (() => {
                      // Label the unrated (tier 0) group "Not rated" only when
                      // some rated items sit above it — so an all-unrated list
                      // (or Music, which carries no ratings) shows no heading.
                      const hasRated = filteredStories.some(s => effectiveRatingForStory(s) > 0)
                      return [5, 4, 3, 2, 1, 0].flatMap(rating => {
                        const group = filteredStories.filter(s => effectiveRatingForStory(s) === rating)
                        if (!group.length) return []
                        const label = rating === 0 ? (hasRated ? 'Not rated' : null) : QUALITY_LABELS[rating]
                        return [
                          <div key={'g-' + rating} className="sticky-group">
                            {label && <div className="story-group-heading">{label}</div>}
                            {group.map(story => <SwipeSave key={story.id} item={storyItem(story, selectedCity, mediaTypeLabel(story.mediaType))}><StoryItem story={story} onSelect={setSelectedStory} omdbData={omdbCache[story.imdbId]} bookData={bookCache[story.isbn]} /></SwipeSave>)}
                          </div>,
                        ]
                      })
                    })()
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        {/* Phones: the city's bookmark beside the Map button. It lives here, not
            in the photo, because the sliding panels trap it under the back
            link's bar, where taps never reach it. */}
        {selectedCity && !selectedStory && detailView !== 'stories' && (
          <SaveButton item={cityItem(selectedCity)} variant="glass" className="mobile-save-btn" />
        )}
        {selectedCity && !selectedStory && !currentFilter.food && !currentFilter.words && (
          <button type="button" className="mobile-map-btn" onClick={openMobileMap}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg>
            Map
          </button>
        )}
      </section>

      <div className={'panel-map' + (mobileMapOpen ? ' panel-map--mobile-open' : '')}>
        {mobileMapOpen && (
          <button type="button" className="map-mobile-close" onClick={closeMobileMap}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>
            List
          </button>
        )}
        <MapboxMap
          shownKey={mobileMapOpen}
          city={selectedCity}
          cities={cities}
          allStories={mapAllStories}
          stories={mapStories}
          omdbCache={omdbCache}
          bookCache={bookCache}
          onCityClick={selectCity}
          threadMode={threadsMapMode}
          aboutPhotos={leftTab === 'about' && !openThreadSlug ? ABOUT_PHOTOS : null}
          saved={leftTab === 'account' && !openThreadSlug && !selectedCity ? savedMap : null}
          onSavedClick={openSaved}
          threadCounts={THREAD_CITY_COUNTS}
          threadCity={threadCity}
          threadWeb={threadsMapMode ? threadWeb : null}
          onThreadCityHover={setHoverCity}
          onThreadCityClick={name => setThreadCity(c => c === name ? null : name)}
          threadPreview={threadsMapMode ? hoverThread : null}
          focusStory={selectedStory}
          onStoryClick={setSelectedStory}
          onStoryPin={pos => {
            if (modalAnchorRef.current) {
              modalAnchorRef.current.style.left = (pos?.x ?? -9999) + 'px'
              modalAnchorRef.current.style.top  = (pos?.y ?? -9999) + 'px'
              // Space between the top of the map and the pin (less the arrow
              // and a margin): the pop-up never grows taller than this, so it
              // can't stick out above the window; it scrolls instead.
              if (pos) modalAnchorRef.current.style.setProperty('--room', Math.max(240, pos.y - 30) + 'px')
            }
          }}
        />
        {selectedStory && (
          <div ref={modalAnchorRef} className={'story-modal-anchor' + (selectedStory.location ? '' : ' story-modal-anchor--center')}>
            <StoryModal key={selectedStory.id} story={selectedStory} onClose={() => setSelectedStory(null)} onOpenMedia={setMediaStory} omdbData={omdbData} bookData={bookData} onOpenStory={setSelectedStory} omdbCache={omdbCache} bookCache={bookCache} saveItem={selectedSaveItem} />
            {selectedStory.location && <div className="story-modal-arrow" />}
          </div>
        )}
        {!openThreadData && <MediaModal story={mediaStory} onClose={() => setMediaStory(null)} />}
        {selectedCity && (
          <div className="map-filter">
            <span className="map-filter__label">Show</span>
            <div className="map-filter__select-wrap">
              <select
                className="map-filter__select"
                value={detailView === 'overview' || currentFilter.words ? 'All' : activeFilter}
                onChange={e => {
                  const v = e.target.value
                  closeStoryWithFade()
                  if (v === 'All') closeSection()
                  else openSection(v)
                }}
              >
                <option value="All">All content</option>
                {/* Words has nothing on the map, so it isn't offered here. */}
                {availableFilters.filter(f => !f.words).map(f => <option key={f.label} value={f.label}>{f.label}</option>)}
                {detailView === 'stories' && activeFilter !== 'All' && !currentFilter.words && !availableFilters.some(f => f.label === activeFilter) && (
                  <option value={activeFilter}>{activeFilter}</option>
                )}
              </select>
              <svg className="map-filter__chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6"/></svg>
            </div>
          </div>
        )}
      </div>

      {/* Mobile story detail panel */}
      <div className={"panel-story" + (selectedStory ? ' panel-story--open' : '')}>
        {selectedStory && selectedStory.mediaType === 'event' && (
          <>
            <div className="mobile-back" onClick={() => setSelectedStory(null)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              Back
            </div>
            <div className="panel-story__scroll" key={selectedStory.id}>
              <div className="panel-story__content panel-story__content--event">
                <EventDetail story={selectedStory} />
              </div>
            </div>
          </>
        )}
        {selectedStory && selectedStory.mediaType === 'landmark' && (
          <>
            <div className="mobile-back" onClick={() => setSelectedStory(null)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              Back
            </div>
            <div className="panel-story__scroll" key={selectedStory.id}>
              <div className="panel-story__content panel-story__content--landmark">
                <LandmarkDetail story={selectedStory} onOpenStory={setSelectedStory} omdbCache={omdbCache} bookCache={bookCache} saveItem={selectedSaveItem} />
              </div>
            </div>
          </>
        )}
        {selectedStory && selectedStory.mediaType !== 'event' && selectedStory.mediaType !== 'landmark' && (() => {
          const s = selectedStory
          const label = mediaTypeLabel(s.mediaType)
          const duration = formatDuration(s.minutes, s.seconds)
          const qualityLabel = QUALITY_LABELS[s.qualityRating] || null
          const url = s.mediaUrl || s.secondaryUrl || null
          const t = s.mediaType?.toLowerCase()
          const isTour = t === 'audiotour'
          const isVideo = ['video', 'movie', 'tv'].includes(t)
          const whyLabel = isVideo ? 'Why watch?' : t === 'audiotour' ? 'Why walk it?' : t === 'book' ? 'Why read?' : 'Why listen?'
          const btnLabel = isVideo ? 'Watch the video' : t === 'audiotour' ? 'Listen to the audio tour' : 'Listen to the episode'
          const hasMedia = url && (isVideo || t === 'podcast' || t === 'audiotour')
          return (
            <>
              <div className="mobile-back" onClick={() => setSelectedStory(s.fromLandmark || null)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
                {s.fromLandmark ? s.fromLandmark.landmark.name : 'Back'}
              </div>
              <div className="panel-story__scroll" key={selectedStory.id}>
                <div className="panel-story__content">
                  <div className="story-modal__header">
                    <SaveButton item={selectedSaveItem} className="story-modal__save" />
                    <StoryIcon story={s} omdbData={omdbData} bookData={bookData} />
                    <div className="story-modal__header-text">
                      <div className="story-modal__type">
                        {label}
                        {s.releaseYear && t !== 'music' && t !== 'book' && <span className="story-modal__year"> · {formatYear(s.releaseYear)}</span>}
                        {s.season && s.episode && <span className="story-modal__year"> · S{s.season} E{s.episode}</span>}
                      </div>
                      {s.creatorName && <div className="story-modal__channel">{(s.mediaType||'').toLowerCase() === 'movie' || (s.mediaType||'').toLowerCase() === 'tv' ? 'Directed by' : 'By'} {s.creatorName}</div>}
                      {s.channelName && <div className="story-modal__channel">from {s.channelName}</div>}
                      {omdbData?.rating && (
                        <div className="story-modal__imdb">
                          <svg viewBox="0 0 24 24" fill="#f5c518" width="14" height="14"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                          <span className="story-modal__imdb-label">IMDb rating</span>
                          {omdbData.rating}<span className="story-modal__imdb-max">/10</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <h2 className="story-modal__title">{s.title}</h2>
                  {s.description && (
                    <>
                      <div className="story-modal__why">{whyLabel}</div>
                      <p className="story-modal__desc">{s.description}</p>
                    </>
                  )}
                  <RyanTake take={STORY_TAKES[s.id]} />
                  <div className="story-modal__meta">
                    {t === 'book' ? (
                      s.goodreadsRating ? (
                        <div className="story-modal__imdb">
                          <svg viewBox="0 0 24 24" fill="#f5c518" width="14" height="14"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>
                          <span className="story-modal__imdb-label">Goodreads rating</span>
                          {formatGoodreads(s.goodreadsRating)}<span className="story-modal__imdb-max">/5</span>
                        </div>
                      ) : null
                    ) : isTour ? (
                      <TourRating story={s} />
                    ) : (
                      <>
                        <QualityStars rating={s.qualityRating} />
                        {qualityLabel && <span className="story-modal__quality-label">{qualityLabel}</span>}
                      </>
                    )}
                    <MetaFacts story={s} />
                    <PlaceName name={s.locationName} />
                    <ThreadLinks ids={[s.id]} />
                  </div>
                  {t === 'music' ? (
                    (() => {
                      const { spotify, apple } = musicLinks(s)
                      if (!spotify && !apple) return null
                      return (
                        <div className="story-modal__btn-row">
                          {spotify && (
                            <a href={spotify} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--spotify">
                              {SPOTIFY_ICON}
                              Listen on Spotify
                            </a>
                          )}
                          {apple && (
                            <a href={apple} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--apple">
                              {APPLE_ICON}
                              Listen on Apple Music
                            </a>
                          )}
                        </div>
                      )
                    })()
                  ) : t === 'book' ? (
                    (() => {
                      const { goodreads, bookshop } = bookLinks(s)
                      if (!goodreads && !bookshop) return null
                      return (
                        <div className="story-modal__btn-row">
                          {goodreads && (
                            <a href={goodreads} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--goodreads">
                              {GOODREADS_ICON}
                              View on Goodreads
                            </a>
                          )}
                          {bookshop && (
                            <a href={bookshop} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--bookshop">
                              {BOOKSHOP_ICON}
                              Buy on Bookshop.org
                            </a>
                          )}
                        </div>
                      )
                    })()
                  ) : (t === 'movie' || t === 'tv') ? (
                    <MovieButtons story={s} />
                  ) : isTour ? (
                    url && (
                      <div className="story-modal__btn-row">
                        <a href={url} target="_blank" rel="noreferrer" className="story-modal__btn story-modal__btn--voicemap">
                          {VOICEMAP_ICON}
                          Get the tour on VoiceMap
                        </a>
                      </div>
                    )
                  ) : hasMedia && (
                    <a href={url} target="_blank" rel="noreferrer" className="story-modal__btn">
                      {isVideo
                        ? <svg viewBox="0 0 24 24" fill="currentColor" className="story-modal__btn-icon"><polygon points="5,3 19,12 5,21"/></svg>
                        : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="story-modal__btn-icon"><path d="M3 18v-6a9 9 0 0118 0v6"/><path d="M21 19a2 2 0 01-2 2h-1a2 2 0 01-2-2v-3a2 2 0 012-2h3zM3 19a2 2 0 002 2h1a2 2 0 002-2v-3a2 2 0 00-2-2H3z"/></svg>
                      }
                      {btnLabel}
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="story-modal__btn-icon"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6M15 3h6v6M10 14L21 3" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </a>
                  )}
                </div>
                <StoryArtwork storyId={s.id} />
                <MiniMap story={s} omdbData={omdbData} bookData={bookData} onOpen={openMapFromStory} />
              </div>
            </>
          )
        })()}
      </div>
      {!openThreadData && !mobileMapOpen && !selectedStory && <TabBar active={leftTab} onSelect={selectBarTab} />}
      <SignInSheet />
      {!online && <div className="offline-note" role="status">You’re offline. Cities, threads, and stories still open, but maps, photos, and audio need a connection.</div>}
      {openThreadData && (
        <ThreadView
          key={openThreadData.slug}
          thread={openThreadData}
          startChapter={threadStart}
          onClose={closeThread}
          backLabel={openThreadData.kind === 'City' ? openThreadData.home : null}
          allThreads={THREADS}
          onOpenThread={openThread}
          mediaOpen={!!mediaStory}
          renderStory={st => <ThreadStory story={st} open={threadStory === st.id} onToggle={id => setThreadStory(cur => cur === id ? null : id)} onOpenMedia={setMediaStory} omdbData={omdbCache[st.imdbId]} bookData={bookCache[st.isbn]} />}
        />
      )}
      {openThreadData && mediaStory && (
        <div className="thread-media"><MediaModal story={mediaStory} onClose={() => setMediaStory(null)} /></div>
      )}
    </div>
    </ThreadContext.Provider>
  )
}
