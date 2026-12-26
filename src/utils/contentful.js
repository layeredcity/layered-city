import { createClient } from 'contentful'
import { smartenEntries, smartQuotes } from './smartQuotes'
import { slugify } from './slugify'
import { IS_NATIVE, SITE } from './remote'
import { repoImage, repoFoodImage, repoWordAudio, repoFoodAudio } from './covers'

const rawClient = createClient({
  space: import.meta.env.VITE_CONTENTFUL_SPACE,
  accessToken: import.meta.env.VITE_CONTENTFUL_TOKEN,
})

// Every response gets typographic quotes and apostrophes (utils/smartQuotes.js).
const client = {
  getEntries: async query => smartenEntries(await rawClient.getEntries(query)),
}

// Contentful's content is copied into the site (public/content/, written by
// scripts/snapshot-content.mjs and refreshed every two hours when it changes),
// so a visit normally makes no Contentful calls at all. Each loader reads the
// copy first and only asks Contentful live when the copy is missing, such as in
// local development or for a city added since the last copy.
const copies = {}
function fromCopy(path) {
  if (!(path in copies)) {
    // A slow or captive network shouldn't hold up the copy shipped in the app.
    const load = url => fetch(url, IS_NATIVE && url.startsWith(SITE) && AbortSignal.timeout ? { signal: AbortSignal.timeout(6000) } : undefined)
      .then(r => (r.ok ? r.json() : null))
      .then(j => (j && Array.isArray(j.items) ? smartenEntries(j) : null))
      .catch(() => null) // a missing file comes back as the app's HTML page
    // The iOS app asks the website first, so new stories appear without an app
    // update, and falls back to the copy it shipped with when offline.
    copies[path] = IS_NATIVE
      ? load(`${SITE}/content/${path}`).then(j => j || load(`/content/${path}`))
      : load(`/content/${path}`)
  }
  return copies[path]
}

export async function fetchCities() {
  const res = (await fromCopy('cities.json')) || await client.getEntries({
    content_type: 'city',
    order: 'fields.cityName',
    limit: 200,
  })
  return res.items.map(item => ({
    id: item.sys.id,
    name: item.fields.cityName,
    country: item.fields.countryName,
    continent: item.fields.continent,
    isFeatured: item.fields.isFeatured,
    coordinates: item.fields.cityCoordinates,
    heroImage: item.fields.cityHeroImage?.fields?.file?.url
      ? 'https:' + item.fields.cityHeroImage.fields.file.url
      : null,
    // Our own copies of the hero image (public/heroes/), when there are any.
    heroLarge: item.fields._heroLarge || null,
    heroThumb: item.fields._heroThumb || null,
    quote: item.fields.cityQuote,
    quoteAttribution: item.fields.cityQuoteAttribution,
    mapHeight: item.fields.cityMapHeight,
    latLngDelta: item.fields.latitudeLongitudeDelta,
    musicPlaylistSpotify: item.fields.musicPlaylistSpotify || null,
    wordsPreamble: item.fields.wordsPreamble || null,
    wordsVariant: item.fields.wordsVariant || 'standard',
    wordsPublished: item.fields.wordsPublished || false,
  }))
}

// The Words tier: a per-city phrasebook. Since Nov 2026 it lives in this repo
// (src/data/words/<city-slug>.json) rather than Contentful, to free up records
// on the free plan. Each city's file is its own small chunk, loaded only when
// that city opens. Category, label, and order are derived in the app (see
// utils/words.js); this returns the flat list for a city.
const WORD_FILES = import.meta.glob('../data/words/*.json', { import: 'default' })

export async function fetchWordsForCity(cityName) {
  const load = WORD_FILES[`../data/words/${slugify(cityName)}.json`]
  if (!load) return []
  const { words } = await load()
  return words.map(w => ({
    id: w.id,
    slot: w.slot,
    local: smartQuotes(w.local),
    phonetic: w.phonetic || null,
    meaning: w.meaning ? smartQuotes(w.meaning) : null,
    context: w.context ? smartQuotes(w.context) : null,
    groupNote: w.groupNote ? smartQuotes(w.groupNote) : null,
    phoneticApproximate: w.phoneticApproximate || false,
    deepCutOrder: w.deepCutOrder ?? null,
    audioUrl: repoWordAudio(w.id),
  }))
}

// Dishes worth eating in a city. Unlike stories, food carries no location — a
// dish outlives the restaurants that serve it — so these never reach the map.
// Ordered by the curated listOrder, with any unordered dish falling to the end.
export async function fetchFoodsForCity(cityId, cityName) {
  const res = (await fromCopy(`foods/${cityId}.json`)) || await client.getEntries({
    content_type: 'food',
    'fields.relatedCity.sys.id': cityId,
    limit: 200,
  })
  return res.items
    .map(item => {
      const f = item.fields
      return {
        id: item.sys.id,
        name: f.foodName,
        englishName: f.foodEnglishName || null,
        description: f.foodDescription,
        listOrder: f.listOrder ?? null,
        audioUrl: repoFoodAudio(item.sys.id),
        // Repo copy first (utils/covers.js); Contentful image as the fallback.
        image: repoFoodImage(cityName, f.foodName)
          || (f.foodImage?.fields?.file?.url ? 'https:' + f.foodImage.fields.file.url : null),
      }
    })
    // Sorted here rather than by the API: Contentful orders by Unicode
    // codepoint, which would put "Pastel" ahead of "Pastéis".
    .sort((a, b) => {
      if (a.listOrder == null && b.listOrder == null) return (a.name || '').localeCompare(b.name || '', 'pt')
      if (a.listOrder == null) return 1
      if (b.listOrder == null) return -1
      return a.listOrder - b.listOrder
    })
}

export async function fetchStoriesForCity(cityId) {
  // Paged: London is past 500 stories, the most one request can return
  // with linked entries included.
  const copy = await fromCopy(`stories/${cityId}.json`)
  const items = copy ? [...copy.items] : []
  for (let skip = 0; !copy; ) {
    const res = await client.getEntries({
      content_type: 'story',
      'fields.relatedCity.sys.id': cityId,
      limit: 400,
      skip,
      include: 2,
    })
    items.push(...res.items)
    skip += res.items.length
    if (!res.items.length || skip >= res.total) break
  }
  return items.filter(item => !isLowRated(item)).map(mapStory)
  // TV is switched off for now (Ryan, Nov 2026): shows stay in Contentful
  // but don't appear anywhere in the app. Remove 'tv' here to bring them back.
    .filter(s => !HIDDEN_TYPES.includes((s.mediaType || '').toLowerCase()))
}

// Podcasts and videos Ryan rated below 3 stars in Contentful are hidden from
// the city lists and map (Ryan, Dec 2026). Threads load their stories
// separately (fetchStoriesByIds), so any a thread uses still show there.
function isLowRated(item) {
  const f = item.fields
  const type = (f.mediaType || f.channel?.fields?.mediaType || '').toLowerCase()
  return UNRATED_TYPES.includes(type) && typeof f.qualityRating === 'number' && f.qualityRating < 3
}

// Specific stories by ID, in the order given (for cross-city threads).
export async function fetchStoriesByIds(ids) {
  const copy = await fromCopy('thread-stories.json')
  const items = copy ? copy.items.filter(it => ids.includes(it.sys.id)) : []
  const missing = ids.filter(id => !items.some(it => it.sys.id === id))
  for (let i = 0; i < missing.length; i += 100) {
    const res = await client.getEntries({ content_type: 'story', 'sys.id[in]': missing.slice(i, i + 100).join(','), limit: 100, include: 2 })
    items.push(...res.items)
  }
  const byId = Object.fromEntries(items.map(it => [it.sys.id, mapStory(it)]))
  return ids.map(id => byId[id]).filter(Boolean)
}

const UNRATED_TYPES = ['podcast', 'video']

function mapStory(item) {
    const f = item.fields
    const channel = f.channel?.fields
    return {
      id: item.sys.id,
      title: f.storyTitle,
      description: f.storyDescription,
      // Podcast and video ratings are hidden until more of them are rated
      // (Ryan, Nov 2026); remove the type check to show them again.
      qualityRating: UNRATED_TYPES.includes((f.mediaType || channel?.mediaType || '').toLowerCase()) ? null : f.qualityRating,
      location: f.storyLocation,
      locationName: f.locationName || null,
      secondaryLocation: f.secondaryLocation,
      mediaUrl: f.mediaUrl,
      secondaryUrl: f.secondaryUrl,
      minutes: f.numberOfMinutes,
      seconds: f.numberOfSeconds,
      publishDate: f.originalPublishDate,
      channelName: channel?.channelName || null,
      creatorName: f.creatorName || null,
      channelIcon: repoImage('channel', f.channel?.sys?.id)
        || (channel?.channelIcon?.fields?.file?.url ? 'https:' + channel.channelIcon.fields.file.url : null),
      // Album art. About half the songs store it as an uploaded asset and the
      // rest as a pasted coverImageUrl; both must show as square album art,
      // not as a book-style portrait cover.
      artworkImage: repoImage('artwork', item.sys.id)
        || (f.artworkImage?.fields?.file?.url ? 'https:' + f.artworkImage.fields.file.url : null)
        || (((f.mediaType || channel?.mediaType || '').toLowerCase() === 'music')
          ? (repoImage('story', item.sys.id) || f.coverImageUrl || null) : null),
      mediaType: f.mediaType || channel?.mediaType || null,
      genre: f.genre || null,
      imdbId: f.imdbId || null,
      isbn: f.isbnNumber || null,
      bookCoverUrl: f.bookCoverUrl || null,
      coverImageUrl: f.coverImageUrl || null,
      // Our own copy of the cover, so a book's art doesn't depend on Open
      // Library being reachable at page load: the repo copy first (see
      // utils/covers.js), then an older Contentful-hosted mirror. Null means
      // the app falls back to coverImageUrl / bookCoverUrl.
      coverAsset: repoImage('story', item.sys.id)
        || (f.coverAsset?.fields?.file?.url ? 'https:' + f.coverAsset.fields.file.url : null),
      goodreadsRating: f.goodreadsRating ?? null,
      // Audio-tour fields (VoiceMap): a 0–5 star rating with its review count,
      // the price, and the walking distance in km (miles derived in the UI).
      rating: f.rating ?? null,
      numberOfRatings: f.numberOfRatings ?? null,
      priceUsd: f.priceUsd ?? null,
      distanceKm: f.distanceKm ?? null,
      releaseYear: f.releaseYear || null,
      season: f.seasonNumber || null,
      episode: f.episodeNumber || null,
      categories: (f.categories || []).map(c => c.fields?.name || c.fields?.categoryName || ''),
    }
}
const HIDDEN_TYPES = ['tv']
