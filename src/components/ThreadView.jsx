// A cross-city thread ("Caravaggio", "Uprisings"): a near full-screen page
// with the story told in chapters on the left and a map of Europe on the
// right. Scrolling the chapters moves the map from stop to stop along the
// route; tapping a stop on the map scrolls to its chapter. On phones the map
// sits in a strip across the top.
//
// The chapters and their story IDs live in src/data/threads.json; the
// stories themselves are ordinary Contentful stories, fetched by ID.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mainMap } from '../utils/mainMap'
import mapboxgl from 'mapbox-gl'
import { fetchStoriesByIds } from '../utils/contentful'
import PHOTOS from '../utils/threadPhotos'
import { threadThumb } from '../utils/threadPhotos'
import { remote } from '../utils/remote'
import { mapStyle } from '../utils/theme'
import { creditName } from '../utils/credit'
import LABELS from '../data/thread-photo-labels.json'
import { sentences } from '../utils/sentences'
import { SaveButton } from './Account'
import AUDIO_MINUTES from 'virtual:audio-minutes'
import { threadItem } from '../utils/saveItems'

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN

const ROUTE_COLOR = '#C8412A'

// A Commons image with a short label for what it shows (thread-photo-labels.json)
// and its credit line (the licences require one). Ryan's own photos have no
// Commons page, so their credit is plain text rather than a link.
function ThreadPhoto({ file, className }) {
  const p = file && PHOTOS[file]
  if (!p) return null
  return (
    <figure className={className}>
      <div className={className + '__frame'}><img src={p.src} alt="" width={p.w} height={p.h} /></div>
      <figcaption>{LABELS[file] && <span className="thread-cap__label">{LABELS[file]}</span>}{(() => { const credit = creditName(p.author) + (p.license ? ` · ${p.license}` : ''); return p.page ? <a href={p.page} target="_blank" rel="noreferrer">{credit}</a> : <span>{credit}</span> })()}</figcaption>
    </figure>
  )
}

function chapterPoints(ch) {
  return ch.points?.length ? ch.points : [{ lat: ch.lat, lon: ch.lon, label: ch.city }]
}

// Stories in a chapter are listed in the same type order as a landmark.
const TYPE_ORDER = ['video', 'podcast', 'book', 'movie', 'tv', 'music', 'audiotour']
const typeRank = s => { const i = TYPE_ORDER.indexOf((s.mediaType || '').toLowerCase()); return i < 0 ? 99 : i }

// The chapter map never zooms in further than this, so a stop still shows its
// surroundings rather than a few streets.
const MAX_ZOOM = 7.5
const NARRATION_ZOOM = 5 // map zoom while narration plays: the region, not the street

// Related threads for the end card: shared cities count most, then the same
// kind (Artists, Music, …). Ties keep the list order.
function relatedThreads(thread, all, n = 3) {
  const cities = new Set(thread.chapters.map(c => c.city))
  return all
    .filter(t => t.slug !== thread.slug)
    .map((t, i) => {
      const shared = new Set(t.chapters.map(c => c.city).filter(c => cities.has(c))).size
      return { t, i, score: shared * 2 + (t.kind === thread.kind ? 3 : 0) }
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, n)
    .map(x => x.t)
}

export default function ThreadView({ thread, onClose, backLabel = null, renderStory, startChapter = null, allThreads = [], onOpenThread, mediaOpen = false }) {
  const scrollRef = useRef(null)
  const mapEl = useRef(null)
  const mapRef = useRef(null)
  const markersRef = useRef([])
  const sectionRefs = useRef([])
  const [active, setActive] = useState(-1) // -1 = the intro, whole route in view
  const [stories, setStories] = useState({})
  // A city's short history moves around one city, so the map works at street
  // scale and skips the route line, which would only zigzag across town.
  const isCity = thread.kind === 'City'
  const maxZoom = isCity ? 15 : MAX_ZOOM
  const narrationZoom = isCity ? 14 : NARRATION_ZOOM

  // Narration (prototype). If public/audio/<slug>/index.json exists (made by
  // scripts/thread-audio.mjs), a Listen button plays the thread aloud one
  // segment at a time and highlights the sentence being read, scrolling to
  // keep it in view.
  const [narration, setNarration] = useState(null)
  const [seg, setSeg] = useState(-1) // segment playing, -1 = stopped
  const playing = seg >= 0
  const [paused, setPaused] = useState(false)
  const [readingKey, setReadingKey] = useState(null)
  const audioRef = useRef(null)
  // ?voices=trial plays a test recording with other voices, from
  // public/audio/<slug>--trial/, when one exists. It sticks for the visit.
  const trial = (() => {
    try {
      if (new URLSearchParams(window.location.search).get('voices') === 'trial') sessionStorage.setItem('lc-voices', 'trial')
      return sessionStorage.getItem('lc-voices') === 'trial'
    } catch { return new URLSearchParams(window.location.search).get('voices') === 'trial' }
  })()
  // A short marimba chime plays before the narration starts and after it ends.
  const chime = true
  const chimedRef = useRef(false)
  const [atEnd, setAtEnd] = useState(false) // narration has reached the end card
  const endRef = useRef(null)
  const leadRef = useRef(null) // timer that starts the narration under the chime
  const audioDir = narration?.dir || thread.slug
  useEffect(() => {
    let live = true
    setNarration(null)
    const load = dir => fetch(remote(`/audio/${dir}/index.json`)).then(r => r.ok ? r.json().catch(() => null) : null).catch(() => null).then(d => d?.segments?.length ? { ...d, dir } : null)
    ;(trial ? load(`${thread.slug}--trial`).then(d => d || load(thread.slug)) : load(thread.slug)).then(d => { if (live && d) setNarration(d) }).catch(() => {})
    return () => { live = false }
  }, [thread.slug, trial])
  const stopNarration = () => {
    const a = audioRef.current
    if (a) { a.pause(); a.removeAttribute('src') }
    setSeg(-1); setPaused(false); setReadingKey(null)
    chimedRef.current = false
    clearTimeout(leadRef.current); leadRef.current = null
  }
  // The chime plays on the same audio element as the narration, so phones that
  // only allow audio started by a tap still play the narration after it.
  const playChime = (a, then) => {
    a.ontimeupdate = null
    a.onended = then
    a.src = remote('/audio/chime.mp3')
    a.volume = 0.7
    a.play().catch(() => then())
  }
  const playSegment = n => {
    if (!narration) return
    const a = audioRef.current || (audioRef.current = new Audio())
    if (n >= narration.segments.length) {
      setAtEnd(true); setReadingKey(null)
      if (chime) playChime(a, stopNarration); else stopNarration()
      return
    }
    setAtEnd(false)
    // Opening chime. Each intro also exists as a file with the chime mixed in
    // at its start (segments[0].chimed, made by scripts/chime-intros.mjs), so
    // the title comes in under the chime's fade on one audio element. Older
    // recordings without it play the chime first and the title after. (An
    // earlier version played the intro on a second, muted element under the
    // chime; on some phones it ran on silently and chapter 1 came first.)
    const opening = chime && !chimedRef.current
    if (opening) chimedRef.current = true
    const sg = narration.segments[n]
    const mixed = opening && sg.chimed
    const lead = mixed ? sg.chimed.lead || 0 : 0
    const src = remote(`/audio/${audioDir}/${mixed ? sg.chimed.file : sg.file}`)
    const start = () => {
      a.volume = 1
      a.src = src
      a.ontimeupdate = () => {
        const t = a.currentTime - lead
        if (t < 0) { setReadingKey(null); return }
        let k = sg.marks[0]?.key
        for (const m of sg.marks) { if (m.t <= t + 0.05) k = m.key; else break }
        setReadingKey(k)
      }
      a.onended = () => playSegment(n + 1)
      a.play().catch(() => {})
      setReadingKey(lead ? null : sg.marks[0]?.key || null)
    }
    setSeg(n); setPaused(false)
    if (opening && !mixed) {
      try { fetch(src).catch(() => {}) } catch { /* only a warm-up */ }
      setReadingKey(null)
      playChime(a, start)
    } else {
      start()
    }
    if ('mediaSession' in navigator) {
      // Lock screen and Control Center: chapter title, the thread's photo, and
      // play, pause, previous, and next chapter.
      try {
        navigator.mediaSession.setActionHandler('previoustrack', () => skip(-1))
        navigator.mediaSession.setActionHandler('nexttrack', () => skip(1))
        navigator.mediaSession.setActionHandler('play', () => { audioRef.current?.play().catch(() => {}); setPaused(false) })
        navigator.mediaSession.setActionHandler('pause', () => { audioRef.current?.pause(); setPaused(true) })
      } catch { /* not supported */ }
      try {
        const art = hero ? [{ src: new URL(hero.src, window.location.href).href, sizes: `${hero.w || 1200}x${hero.h || 1200}`, type: 'image/webp' }] : []
        navigator.mediaSession.metadata = new window.MediaMetadata({ title: n === 0 ? thread.title : thread.chapters[n - 1].heading, artist: 'Layered City', album: thread.title, artwork: art })
      } catch { /* not supported */ }
    }
  }
  // Previous / next chapter. "Previous" first restarts the current chapter
  // if it's more than a few seconds in, like a music player.
  const segRef = useRef(-1)
  segRef.current = seg
  const skip = d => {
    const a = audioRef.current
    const cur = segRef.current
    if (cur < 0 || !narration) return
    if (d < 0 && a && a.currentTime > 3) { a.currentTime = 0; return }
    const n = Math.min(Math.max(0, cur + d), narration.segments.length - 1)
    if (n !== cur || d < 0) playSegment(n)
  }
  const togglePause = () => {
    const a = audioRef.current
    if (!a) return
    if (leadRef.current) { clearTimeout(leadRef.current); leadRef.current = null; setPaused(true); return }
    if (a.paused) { a.play().catch(() => {}); setPaused(false) } else { a.pause(); setPaused(true) }
  }
  useEffect(() => () => { audioRef.current?.pause() }, [])
  // Opening a video or podcast pauses the narration, so the two don't play
  // over each other. It stays paused; the player bar resumes it.
  const pauseNarration = () => {
    if (segRef.current < 0) return
    if (leadRef.current) { clearTimeout(leadRef.current); leadRef.current = null }
    audioRef.current?.pause()
    setPaused(true)
  }
  useEffect(() => { if (mediaOpen) pauseNarration() }, [mediaOpen]) // eslint-disable-line react-hooks/exhaustive-deps
  // Listen and watch links that open in a new tab (Spotify, Apple Podcasts,
  // YouTube) pause it too.
  const onLinkClick = e => {
    const link = e.target.closest?.('a[href]')
    if (link && link.target === '_blank') pauseNarration()
  }
  // On phones the map card sits over the top of the text column, which runs
  // underneath it. Scrolling treats the column as starting below the map.
  const mapInset = (root, box) => {
    const m = root.parentElement?.querySelector('.thread__map')?.getBoundingClientRect()
    if (!m || m.right <= box.left || m.left >= box.right || m.top > box.top + 1 || m.bottom <= box.top) return 0
    return m.bottom - box.top
  }
  // Follow the sentence being read, gently. Scroll only when it is about to
  // pass behind the player bar (or has gone off the top), and then only as far
  // as needed to put it a little past halfway down. While the chapter's photo
  // can stay in view without hiding the sentence, stop with the photo's top
  // edge at the top of the column, since the text often describes what's in it.
  useEffect(() => {
    const root = scrollRef.current
    if (!readingKey || !root) return
    if (/^c\d+-h$/.test(readingKey)) return // a new chapter: handled below
    const el = root.querySelector(`[data-rk="${readingKey}"]`)
    if (!el) return
    const box = root.getBoundingClientRect()
    const inset = mapInset(root, box)
    const r = el.getBoundingClientRect()
    // Positions measured from the top of the visible part of the column.
    const top = r.top - box.top - inset, bottom = r.bottom - box.top - inset
    const vis = root.clientHeight - inset
    const floor = vis - 110 // clear of the player bar
    if (top >= vis * 0.08 && bottom <= floor) return
    let target
    if (top < vis * 0.08) {
      target = root.scrollTop + top - vis * 0.3
    } else {
      const need = root.scrollTop + bottom - floor
      target = Math.max(need, root.scrollTop + top - vis * 0.55)
      const photo = el.closest('.thread-ch')?.querySelector('.thread-img')
      if (photo) {
        const photoTop = root.scrollTop + photo.getBoundingClientRect().top - box.top - inset - 12
        if (photoTop > root.scrollTop) target = Math.max(need, Math.min(target, photoTop))
      }
    }
    root.scrollTo({ top: target, behavior: 'smooth' })
  }, [readingKey])
  const rd = k => 'rd' + (readingKey === k ? ' is-reading' : '')
  // The Listen button shows right away for a narrated thread, from the minutes
  // counted at build time (vite.config.js), instead of after index.json loads.
  const knownMin = trial ? 0 : AUDIO_MINUTES[thread.slug] || 0
  const totalMin = narration ? Math.max(1, Math.round(narration.segments.reduce((t, x) => t + (x.dur || 0), 0) / 60)) : knownMin
  // A tap on Listen before index.json has loaded plays as soon as it has.
  const [listenQueued, setListenQueued] = useState(false)
  useEffect(() => { setListenQueued(false) }, [thread.slug])
  useEffect(() => { if (listenQueued && narration) { setListenQueued(false); playSegment(0) } }, [listenQueued, narration])

  const hero = thread.image && PHOTOS[thread.image]

  const allIds = useMemo(() => thread.chapters.flatMap(c => c.stories), [thread])
  useEffect(() => {
    let live = true
    fetchStoriesByIds(allIds).then(list => { if (live) setStories(Object.fromEntries(list.map(s => [s.id, s]))) }).catch(() => {})
    return () => { live = false }
  }, [allIds])

  // Every stop, for fitting the whole route.
  const bounds = useMemo(() => {
    const b = new mapboxgl.LngLatBounds()
    thread.chapters.forEach(c => chapterPoints(c).forEach(p => b.extend([p.lon, p.lat])))
    return b
  }, [thread])

  // Map: route line plus a numbered marker per chapter (one per point for
  // chapters that span several cities).
  useEffect(() => {
    // On desktop a short history starts its map where the city map was and
    // eases to the history's area while it fades in (see .thread-overlay--slide).
    const from = isCity && window.matchMedia('(min-width: 769px)').matches && mainMap.current
    const fit = { padding: 70, ...(isCity ? { maxZoom: 14 } : {}) }
    const map = new mapboxgl.Map({
      container: mapEl.current,
      style: mapStyle('mapbox://styles/mapbox/light-v11'),
      ...(from ? { center: from.getCenter(), zoom: from.getZoom(), bearing: from.getBearing(), pitch: from.getPitch() } : { bounds, fitBoundsOptions: fit }),
      attributionControl: false,
    })
    if (from) map.once('load', () => map.fitBounds(bounds, { ...fit, duration: 1200, essential: true }))
    map.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right')
    mapRef.current = map
    map.on('load', () => {
      const main = thread.chapters.filter(c => !c.points?.length).map(c => [c.lon, c.lat])
      map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: main } } })
      map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': ROUTE_COLOR, 'line-width': 2.5, 'line-opacity': 0.75 }, layout: { 'line-cap': 'round', 'line-join': 'round' } })
    })
    markersRef.current = []
    // Each marker is the numbered circle with the place name to its right;
    // the name shows only while that stop is the active one.
    thread.chapters.forEach((c, i) => {
      chapterPoints(c).forEach(p => {
        const name = c.points?.length ? p.label : (c.shortPlace || c.city)
        const wrap = document.createElement('div')
        wrap.className = 'thread-marker-wrap'
        const el = document.createElement('button')
        el.type = 'button'
        el.className = 'thread-marker'
        el.textContent = String(i + 1)
        el.title = c.points?.length ? p.label : c.place
        el.addEventListener('click', () => {
          sectionRefs.current[i]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        })
        const label = document.createElement('span')
        label.className = 'thread-marker__label'
        label.textContent = name
        wrap.append(el, label)
        const m = new mapboxgl.Marker({ element: wrap }).setLngLat([p.lon, p.lat]).addTo(map)
        markersRef.current.push({ i, el, wrap, m })
      })
    })
    return () => map.remove()
  }, [thread, bounds, isCity])

  // While narration plays, the map follows the narrator: it starts moving to a
  // chapter as soon as its title begins, rather than waiting for the scroll.
  const narratingRef = useRef(false)
  useEffect(() => {
    narratingRef.current = seg >= 0 && !paused
    if (seg >= 0 && !paused) setActive(atEnd ? -1 : seg - 1)
  }, [seg, paused, atEnd])

  // At the end of the narration, bring the end card up and pull the map back
  // to the whole route.
  useEffect(() => {
    const root = scrollRef.current, el = endRef.current
    if (!atEnd || !root || !el) return
    setActive(-1)
    const box = root.getBoundingClientRect()
    const top = root.scrollTop + el.getBoundingClientRect().top - box.top - mapInset(root, box)
    root.scrollTo({ top, behavior: 'smooth' })
  }, [atEnd])

  // At the start of each chapter, bring its top to the top of the column, so
  // the reading starts high with the photo in view below the heading.
  // The intro gets the same treatment: if any of it would sit behind the
  // player bar (or it has been scrolled away), bring the title near the top,
  // with the bottom of the photo still showing behind it.
  useEffect(() => {
    const root = scrollRef.current
    if (!root || seg < 0) return
    const box = root.getBoundingClientRect()
    const inset = mapInset(root, box)
    if (seg === 0) {
      const head = root.querySelector('.thread__head')
      const intro = root.querySelector('.thread__intro') || root.querySelector('.thread__dek')
      if (!head || !intro) return
      const headTop = head.getBoundingClientRect().top - box.top - inset
      const introBottom = intro.getBoundingClientRect().bottom - box.top - inset
      if (headTop >= 0 && introBottom <= root.clientHeight - inset - 110) return
      root.scrollTo({ top: Math.max(0, root.scrollTop + headTop - 64), behavior: 'smooth' })
      return
    }
    const el = sectionRefs.current[seg - 1]
    if (!el) return
    const top = root.scrollTop + el.getBoundingClientRect().top - box.top - inset
    root.scrollTo({ top, behavior: 'smooth' })
  }, [seg])

  // Otherwise, which chapter is being read: the one crossing a line 35% down
  // the column.
  useEffect(() => {
    const root = scrollRef.current
    const onScroll = () => {
      if (narratingRef.current) return
      const box = root.getBoundingClientRect()
      const inset = mapInset(root, box)
      const line = box.top + inset + (root.clientHeight - inset) * 0.35
      let idx = -1
      sectionRefs.current.forEach((el, i) => { if (el && el.getBoundingClientRect().top <= line) idx = i })
      // At the very bottom the last chapter counts as read, even if it's too
      // short for its top to reach the line.
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) idx = sectionRefs.current.length - 1
      setActive(idx)
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => root.removeEventListener('scroll', onScroll)
  }, [])

  // Opened from a story: jump to the chapter it belongs to.
  useEffect(() => {
    if (startChapter == null) return
    const t = setTimeout(() => sectionRefs.current[startChapter]?.scrollIntoView({ block: 'start' }), 350)
    return () => clearTimeout(t)
  }, [startChapter, thread])

  // Move the map to the chapter being read.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    // A short history's intro shows every number filled red, for some color
    // on the pale map; once a chapter is reached they return to red on white.
    mapEl.current?.classList.toggle('thread__map--intro', isCity && active < 0)
    markersRef.current.forEach(({ i, el, wrap }) => {
      el.classList.toggle('is-active', i === active)
      el.classList.toggle('is-past', i < active)
      wrap.classList.toggle('is-active', i === active)
    })
    const narrow = window.innerWidth <= 768
    const pad = narrow ? 36 : 80
    if (active < 0) { map.fitBounds(bounds, { padding: pad, duration: 1600, ...(isCity ? { maxZoom: 14 } : {}) }); return }
    const c = thread.chapters[active]
    if (c.points?.length) {
      const b = new mapboxgl.LngLatBounds()
      c.points.forEach(p => b.extend([p.lon, p.lat]))
      map.fitBounds(b, { padding: pad, duration: 2200, essential: true, ...(playing ? { maxZoom: narrationZoom } : {}) })
    } else {
      // While narration plays, stay zoomed out so the listener keeps a sense
      // of where each stop sits in Europe; browsing by scroll zooms in closer.
      const z = Math.min(isCity ? c.zoom : c.zoom - 3, playing ? narrationZoom : maxZoom) - (narrow ? 1 : 0)
      map.flyTo({ center: [c.lon, c.lat], zoom: Math.max(isCity ? 11 : 3.5, z), duration: 2200, curve: isCity ? 1.2 : 0.8, essential: true })
    }
  }, [active, thread, bounds, playing, isCity, maxZoom, narrationZoom])

  // A city's short history slides in over the city page and slides back out
  // to it, like the drill-down into a category on the city page.
  const [leaving, setLeaving] = useState(false)
  const close = useCallback(() => {
    if (!isCity || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { onClose(); return }
    setLeaving(true)
    setTimeout(onClose, 380)
  }, [isCity, onClose])

  // Esc closes.
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  return (
    <div className={'thread-overlay' + (isCity ? ' thread-overlay--slide' : '') + (leaving ? ' is-leaving' : '')} onClick={close}>
      <div className="thread" onClick={e => e.stopPropagation()} role="dialog" aria-label={thread.title}>
        <button className="thread__close" onClick={close} aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" /></svg>
        </button>
        <div className="thread__map" ref={mapEl} />
        <div className="thread__scroll" ref={scrollRef} onClickCapture={onLinkClick}>
          {/* A city's short history opens from the city page; this goes back to it. */}
          {backLabel && (
            <button type="button" className="thread-back" onClick={close}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
              {backLabel}
            </button>
          )}
          {/* Top block on the city page's royal blue, like a landmark: the photo
              tinted and fading into the blue, then the heading and intro in
              light type, then the photo credit. The chapters stay on white. */}
          <div className="thread-top">
            {hero && (
              <div className="thread-top__hero" style={{ backgroundImage: `url(${threadThumb(thread.image)})`, backgroundSize: 'cover', backgroundPosition: thread.imagePos || 'center' }}>
                <img src={hero.src} alt="" width={hero.w} height={hero.h} style={thread.imagePos ? { objectPosition: thread.imagePos } : undefined} />
                <div className="thread-top__overlay" />
              </div>
            )}
          <header className={'thread__head' + (hero ? ' thread__head--over' : '')}>
            <div className="thread__kicker">{isCity ? 'Short history' : 'Thread'}</div>
            <h1 className={"thread__title " + rd('title')} data-rk="title">{(() => {
              // City histories break after "A short history", as on the city page's card.
              const m = isCity && thread.title.match(/^(A short history) (of .+)$/)
              return m ? <>{m[1]}<br />{m[2]}</> : thread.title
            })()}</h1>
            <div className="thread__dates">{thread.dates}</div>
            <div className="thread__actions">
            {(narration || knownMin > 0) && (
              <button type="button" className="thread-listen" onClick={() => (!narration ? setListenQueued(true) : seg < 0 ? playSegment(0) : togglePause())}>
                {seg >= 0 && !paused
                  ? <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
                  : <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>}
                {seg < 0 ? `Listen · ${totalMin} min` : paused ? 'Resume' : 'Pause'}
              </button>
            )}
              <SaveButton item={threadItem(thread)} variant="pill" className="thread__save" />
            </div>
            {/* The intro's first sentence is the lead, set larger; the rest of
                the intro runs on as one paragraph. */}
            {(() => {
              const ss = sentences(thread.intro.join(' '))
              return <>
                <p className="thread__dek"><span className={rd('i-0')} data-rk="i-0">{ss[0]}</span></p>
                {ss.length > 1 && <p className="thread__intro">{ss.slice(1).map((x, j) => <span key={j} className={rd(`i-${j + 1}`)} data-rk={`i-${j + 1}`}>{x} </span>)}</p>}
              </>
            })()}
            {hero && (
              <a className="thread-top__credit" href={hero.page} target="_blank" rel="noreferrer">
                {LABELS[thread.image] ? `${LABELS[thread.image]} · ` : ''}Photo: {creditName(hero.author)}{hero.license ? ` · ${hero.license}` : ''}
              </a>
            )}
          </header>
          </div>
          <ol className="thread__chapters">
            {thread.chapters.map((c, i) => (
              <li key={i} ref={el => { sectionRefs.current[i] = el }} className={'thread-ch' + (i === active ? ' is-active' : '')}>
                <div className="thread-ch__rail">{narration
                  ? <button type="button" className="thread-ch__num thread-ch__num--play" onClick={() => playSegment(i + 1)} aria-label={`Listen from chapter ${i + 1}`} title="Listen from here">{i + 1}</button>
                  : <span className="thread-ch__num">{i + 1}</span>}</div>
                <div className="thread-ch__body">
                  <div className="thread-ch__when">{c.when}</div>
                  <h2 className={"thread-ch__heading " + rd(`c${i}-h`)} data-rk={`c${i}-h`}>{c.heading}</h2>
                  <div className="thread-ch__place">{c.place}</div>
                  <ThreadPhoto file={c.image} className="thread-img" />
                  <p className="thread-ch__text">{sentences(c.text).map((x, j) => <span key={j} className={rd(`c${i}-${j}`)} data-rk={`c${i}-${j}`}>{x} </span>)}</p>
                  {c.tip && <p className="thread-ch__tip"><span className="thread-ch__tip-label">If you go</span>{c.tip}</p>}
                  {c.stories.length > 0 && (
                    <div className={'thread-ch__stories ' + rd(`c${i}-m`)} data-rk={`c${i}-m`}>
                      {c.mediaNote
                        // Listed in the order the narrator describes them. While one
                        // is being described it plays its hover state and the others dim.
                        ? c.stories.map((id, j) => {
                          const st = stories[id]
                          if (!st) return null
                          const k = `c${i}-m${j}`
                          const describing = readingKey && readingKey.startsWith(`c${i}-m`) && readingKey !== `c${i}-m`
                          return <div key={st.id} data-rk={k} className={'thread-ch__story' + (readingKey === k ? ' is-described' : describing ? ' is-dimmed' : '')}>{renderStory(st)}</div>
                        })
                        : c.stories.map(id => stories[id]).filter(Boolean).sort((a, b) => typeRank(a) - typeRank(b)).map(st => <div key={st.id}>{renderStory(st)}</div>)}
                    </div>
                  )}
                </div>
              </li>
            ))}
            {/* The end: the rail runs on to a last red stop, then a few related
                threads, listed like the chapter's stories. */}
            <li ref={endRef} className={'thread-ch thread-ch--end' + (atEnd ? ' is-here' : '')}>
              <div className="thread-ch__rail"><span className="thread-ch__num thread-ch__num--end" aria-hidden="true"><span className="thread-ch__stop" /></span></div>
              <div className="thread-ch__body">
                <h2 className="thread-ch__heading thread-end__heading">The end</h2>
                <div className="thread-ch__place">{thread.title} · {thread.dates}</div>
                {onOpenThread && (() => {
                  const rel = relatedThreads(thread, allThreads)
                  return rel.length > 0 && <>
                    <div className="thread-end__more">More to explore</div>
                    <div className="thread-ch__stories thread-end__list">
                      {rel.map(t => (
                        <div key={t.slug} className="story-item" role="link" tabIndex={0} onClick={() => onOpenThread(t.slug)} onKeyDown={e => { if (e.key === 'Enter') onOpenThread(t.slug) }}>
                          <span className="story-item__icon-viz">
                            {PHOTOS[t.image]
                              ? <img className="story-item__icon-podcast thread-end__thumb" src={threadThumb(t.image)} alt="" style={t.imagePos ? { objectPosition: t.imagePos } : undefined} />
                              : <span className="story-item__icon-podcast thread-end__thumb" />}
                          </span>
                          <div className="story-item__body">
                            <div className="story-item__title">{t.title}</div>
                            <div className="story-item__meta">
                              <span className="story-item__type">Thread</span>
                              <span className="story-item__source">{t.kind === 'City' ? 'Short history' : t.kind}</span>
                            </div>
                            <div className="story-item__meta story-item__facts">
                              <span className="story-modal__meta-item">{t.dates}</span>
                              <span className="story-modal__meta-item">{new Set(t.chapters.map(c => c.city)).size} cities</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                })()}
              </div>
            </li>
          </ol>
          {seg >= 0 && (
            <div className="thread-player">
              <button type="button" className="thread-player__btn" onClick={togglePause} aria-label={paused ? 'Resume' : 'Pause'}>
                {paused
                  ? <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
                  : <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>}
              </button>
              {/* Two short lines: what the chapter is about, then where and which stop.
                  Chapters carry a `short` label (and `shortPlace` when the city
                  field isn't the real place); otherwise the heading is used. */}
              <div className="thread-player__label">
                {atEnd
                  ? <><span className="thread-player__title">The end</span><span className="thread-player__sub">{thread.title}</span></>
                  : seg === 0
                  ? <><span className="thread-player__title">{thread.title}</span><span className="thread-player__sub">Introduction</span></>
                  : (c => <><span className="thread-player__title">{c.short || c.heading}</span><span className="thread-player__sub">{seg} of {thread.chapters.length} · {c.shortPlace || c.city}</span></>)(thread.chapters[seg - 1])}
              </div>
              <button type="button" className="thread-player__btn thread-player__btn--skip" onClick={() => skip(-1)} aria-label="Previous chapter">
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="2.5" height="14" rx="1" /><path d="M19 6.2v11.6a1 1 0 0 1-1.53.85L9.6 13.7a.85.85 0 0 1 0-1.44l7.87-4.95A1 1 0 0 1 19 6.2z" /></svg>
              </button>
              <button type="button" className="thread-player__btn thread-player__btn--skip" onClick={() => skip(1)} disabled={seg >= narration.segments.length - 1} aria-label="Next chapter">
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="16.5" y="5" width="2.5" height="14" rx="1" /><path d="M5 6.2v11.6a1 1 0 0 0 1.53.85l7.87-4.95a.85.85 0 0 0 0-1.44L6.53 7.31A1 1 0 0 0 5 6.2z" /></svg>
              </button>
              <button type="button" className="thread-player__btn thread-player__btn--stop" onClick={stopNarration} aria-label="Stop">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" /></svg>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
