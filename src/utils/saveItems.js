// What gets stored when someone saves a city, thread, story, or landmark: an
// id to open it again, plus a title, a short subtitle, and a picture so the
// Account tab can list it without loading anything.
import { threadThumb } from './threadPhotos'

export const cityItem = city => city && ({
  key: 'city:' + city.id, type: 'city', id: city.id, title: city.name, sub: city.country || '',
  img: city.heroThumb || (city.heroImage ? city.heroImage + '?w=128&h=128&fit=fill' : ''),
})

export const threadItem = t => t && ({
  key: 'thread:' + t.slug, type: 'thread', id: t.slug, title: t.title,
  sub: t.kind === 'City' ? 'Short history' : 'Thread', img: threadThumb(t.image),
})

export function storyItem(s, city, typeLabel) {
  if (!s || !city || s.mediaType === 'event') return null
  const loc = s.location?.lat != null ? { lat: s.location.lat, lon: s.location.lon } : {}
  const base = { cityId: city.id, cityName: city.name, ...loc }
  if (s.mediaType === 'landmark') {
    return { ...base, key: `landmark:${city.id}/${s.id}`, type: 'landmark', id: s.id, title: s.landmark?.name || s.title,
      sub: s.landmark?.label || 'Landmark', img: s.landmark?.photo?.src || '' }
  }
  return { ...base, key: 'story:' + s.id, type: 'story', id: s.id, mediaType: (s.mediaType || '').toLowerCase(), title: s.title, sub: s.creatorName || typeLabel || '',
    img: s.coverAsset || s.artworkImage || s.coverImageUrl || s.bookCoverUrl || s.channelIcon || '' }
}
