import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { THREADS, SECTIONS, listTitle, findCover, crossingsAt, crossingCount, cover, photo, loadStories, loadNarration } from './data.js'
import { sentences } from '../../src/utils/sentences.js'
import LineMap from './LineMap.jsx'

// Routes live in the hash so deep links work on a static host:
// #/  ·  #/s/<section>  ·  #/t/<thread>[/<chapter>]
function parseHash() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (p[0] === 's') return { screen: 'section', section: p[1] }
  if (p[0] === 't' && THREADS[p[1]]) return { screen: 'thread', slug: p[1], chapter: p[2] != null ? +p[2] : null }
  return { screen: 'home' }
}
const go = (h) => { location.hash = h }
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`

function store(k, v) { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)) } catch {} }
function recall(k) { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }

export default function App() {
  const [route, setRoute] = useState(parseHash)
  useEffect(() => {
    const on = () => { setRoute(parseHash()); window.scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  const player = usePlayer()

  return (
    <div className={'tg' + (player.slug ? ' tg--playing' : '')}>
      {route.screen === 'home' && <Home player={player} />}
      {route.screen === 'section' && <Section name={route.section} />}
      {route.screen === 'thread' && <Thread key={route.slug} slug={route.slug} chapter={route.chapter} player={player} />}
      {player.slug && <PlayerBar player={player} />}
    </div>
  )
}

function Mark({ size = 30 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <path d="M14 60 H106" stroke="#F2A541" strokeWidth="12" strokeLinecap="round" />
      <path d="M36 104 L84 16" stroke="#3CC7A6" strokeWidth="12" strokeLinecap="round" />
      <rect x="42" y="46" width="36" height="28" rx="14" fill="#0F1530" stroke="#EEF0F7" strokeWidth="6" />
    </svg>
  )
}

function Img({ p, className, alt = '' }) {
  if (!p) return <div className={className + ' tg-img--empty'} />
  return <img className={className} src={p.src} alt={alt} loading="lazy" />
}

// ── Home ────────────────────────────────────────────────────────────
function Home({ player }) {
  const last = recall('tg-last')
  const cont = THREADS[last?.slug] ? last : { slug: 'coffee-world', seg: 0 }
  const t = THREADS[cont.slug]
  const at = cont.seg > 0 ? t.chapters[cont.seg - 1]?.short : 'Start'
  return (
    <main className="tg-page">
      <header className="tg-brand"><Mark /><span>tangents</span></header>
      <a className="tg-continue" href={`#/t/${t.slug}`}>
        <Img p={cover(t.slug)} className="tg-continue__img" />
        <div className="tg-continue__body">
          <span className="tg-bar" style={{ background: t.color }} />
          <div className="tg-continue__text">
            <div className="tg-eyebrow">{last ? 'Continue' : 'Start here'}</div>
            <div className="tg-continue__title">{t.title}</div>
            <div className="tg-muted">{cont.seg > 0 ? `Stop ${cont.seg} of ${t.chapters.length} · ${at}` : plural(t.chapters.length, 'stop')}</div>
          </div>
          <button className="tg-play" aria-label={`Play ${t.title}`} onClick={(e) => { e.preventDefault(); player.play(t.slug, cont.seg || 0); go(`#/t/${t.slug}`) }}>
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="#0F1530" /></svg>
          </button>
        </div>
      </a>
      <Lines />
    </main>
  )
}

// The lines map: sections down the left, like a legend of subway lines,
// staying in view while the threads of every section scroll past on the
// right. Each section's threads sit on one track in the section's color.
function Lines() {
  const [on, setOn] = useState(SECTIONS[0].slug)
  const [mins, setMins] = useState({})
  const rail = useRef(null)
  useEffect(() => {
    Object.keys(THREADS).forEach(x => loadNarration(x).then(n => {
      if (n) setMins(m => ({ ...m, [x]: Math.round(n.segments.reduce((a, s) => a + (s.dur || 0), 0) / 60) }))
    }))
    // The section whose heading most recently passed the top of the screen.
    const els = SECTIONS.map(s => document.getElementById(`sec-${s.slug}`))
    const pick = () => {
      let cur = SECTIONS[0].slug
      els.forEach((el, i) => { if (el && el.getBoundingClientRect().top < 140) cur = SECTIONS[i].slug })
      setOn(cur)
    }
    addEventListener('scroll', pick, { passive: true }); pick()
    return () => removeEventListener('scroll', pick)
  }, [])
  useEffect(() => {
    rail.current?.querySelector(`[data-s="${on}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [on])
  const jump = (e, s) => {
    e.preventDefault()
    const el = document.getElementById(`sec-${s}`)
    if (el) scrollTo({ top: el.getBoundingClientRect().top + scrollY - 16, behavior: 'smooth' })
  }
  return (
    <div className="tg-lines">
      <nav className="tg-rail" ref={rail} aria-label="Sections">
        {SECTIONS.map(s => (
          <a key={s.slug} data-s={s.slug} href={`#/s/${s.slug}`} onClick={e => jump(e, s.slug)}
            className={'tg-rail__item' + (on === s.slug ? ' tg-rail__item--on' : '')}
            style={{ '--c': s.color }}>
            <span className="tg-rail__bar" />{s.name}
          </a>
        ))}
      </nav>
      <div className="tg-lines__list">
        {SECTIONS.map(s => (
          <section key={s.slug} id={`sec-${s.slug}`} className="tg-sec" style={{ '--c': s.color }}>
            <h2 className="tg-sec__name">{s.name}</h2>
            <ol className="tg-sec__track">
              {s.threads.map(x => {
                const t = THREADS[x]
                return (
                  <li key={x}>
                    <a className="tg-station" href={`#/t/${x}`}>
                      <i className="tg-station__dot" />
                      <Img p={cover(x)} className="tg-station__img" />
                      <span className="tg-station__text">
                        <span className="tg-station__title">{listTitle(t)}</span>
                        <span className="tg-dim tg-small">{[plural(t.chapters.length, 'stop'), mins[x] && `${mins[x]} min`].filter(Boolean).join(' · ')}</span>
                      </span>
                    </a>
                  </li>
                )
              })}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}

// ── Section ─────────────────────────────────────────────────────────
function Section({ name }) {
  const s = SECTIONS.find(x => x.slug === name) || SECTIONS[0]
  const [mins, setMins] = useState({})
  useEffect(() => {
    s.threads.forEach(slugName => loadNarration(slugName).then(n => {
      if (n) setMins(m => ({ ...m, [slugName]: Math.round(n.segments.reduce((a, x) => a + (x.dur || 0), 0) / 60) }))
    }))
  }, [s])
  return (
    <main className="tg-page">
      <a className="tg-back" href="#/"><Chevron /> All lines</a>
      <h1 className="tg-h1">{s.name}</h1>
      <div className="tg-muted">{plural(s.threads.length, 'line')}</div>
      <div className="tg-rows">
        {s.threads.map(slugName => {
          const t = THREADS[slugName], n = crossingCount(slugName)
          return (
            <a key={slugName} className="tg-row" href={`#/t/${slugName}`}>
              <span className="tg-row__line" style={{ background: t.color }} />
              <Img p={cover(slugName)} className="tg-row__img" />
              <div className="tg-row__text">
                <div className="tg-row__title">{listTitle(t)}</div>
                <div className="tg-muted tg-small">{[plural(t.chapters.length, 'stop'), mins[slugName] && `${mins[slugName]} min`].filter(Boolean).join(' · ')}</div>
                {n > 0 && <div className="tg-dim tg-small">{plural(n, 'crossing')}</div>}
              </div>
            </a>
          )
        })}
      </div>
    </main>
  )
}

function Chevron() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
}

// ── Thread ──────────────────────────────────────────────────────────
function Thread({ slug: slugName, chapter, player }) {
  const t = THREADS[slugName]
  const [stories, setStories] = useState({})
  const [narr, setNarr] = useState(null)
  useEffect(() => { loadStories().then(setStories); loadNarration(slugName).then(setNarr) }, [slugName])
  useEffect(() => {
    if (chapter != null) document.getElementById(`ch-${chapter}`)?.scrollIntoView({ block: 'start' })
  }, [chapter])

  const minutes = narr ? Math.round(narr.segments.reduce((a, x) => a + (x.dur || 0), 0) / 60) : null
  const crossings = useMemo(() => t.chapters.map((_, i) => crossingsAt(slugName, i)), [slugName])
  const nCross = crossings.filter(c => c.length).length
  const here = player.slug === slugName
  const active = here ? player.key : null

  // Intro sentences are numbered across paragraphs, as the narration is.
  let n = 0
  const intro = (t.intro || []).map(p => sentences(p).map(s => ({ s, k: `i-${n++}` })))

  // Follow the narrator: keep the sentence being read on screen.
  useEffect(() => {
    if (!active || !player.playing) return
    const el = document.querySelector(`[data-k="${active}"]`)
    if (!el) return
    const r = el.getBoundingClientRect(), bottom = innerHeight - 150
    if (r.top < 70 || r.bottom > bottom) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [active, player.playing])

  return (
    <main className="tg-thread">
      <div className="tg-hero">
        <Img p={cover(slugName)} className="tg-hero__img" />
        <a className="tg-hero__back" href={history.length > 1 ? undefined : '#/'} onClick={(e) => { if (history.length > 1) { e.preventDefault(); history.back() } }} aria-label="Back"><Chevron /></a>
      </div>
      <div className="tg-page tg-page--thread">
        <div className="tg-label" style={{ color: t.color }}><span style={{ background: t.color }} />{plural(t.chapters.length, 'stop')}{nCross ? ` · ${plural(nCross, 'crossing')}` : ''}</div>
        <h1 className="tg-h1"><span data-k="title" className={active === 'title' ? 'tg-on' : ''}>{t.title}</span></h1>
        {t.dates && <div className="tg-muted">{t.dates}</div>}
        {narr && (
          <button className="tg-listen" onClick={() => (here && player.playing ? player.pause() : here ? player.resume() : player.play(slugName, 0))}>
            <span className="tg-listen__icon">{here && player.playing
              ? <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" fill="#3CC7A6" /><rect x="14" y="5" width="4" height="14" fill="#3CC7A6" /></svg>
              : <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="#3CC7A6" /></svg>}</span>
            {here && player.playing ? 'Pause' : here ? 'Resume' : `Listen · ${minutes} min`}
          </button>
        )}
        <div className="tg-intro">
          {intro.map((p, i) => <p key={i}>{p.map(({ s, k }) => <span key={k} data-k={k} className={active === k ? 'tg-on' : ''}>{s} </span>)}</p>)}
        </div>

        <h2 className="tg-eyebrow tg-eyebrow--section">The line</h2>
        <LineMap chapters={t.chapters} color={t.color} active={here ? player.seg - 1 : chapter ?? -1} onStop={i => go(`#/t/${slugName}/${i}`)} />
        <ol className="tg-line">
          {t.chapters.map((c, i) => {
            const isNow = here && player.seg === i + 1
            return (
              <li key={i} className="tg-stop">
                <div className="tg-stop__track">
                  <span style={{ background: i === 0 ? 'transparent' : t.color }} />
                  <i style={{ borderColor: crossings[i].length ? '#EEF0F7' : t.color, background: isNow ? t.color : '#0F1530' }} />
                  <span style={{ background: i === t.chapters.length - 1 ? 'transparent' : t.color }} />
                </div>
                <div className="tg-stop__body">
                  <a className="tg-stop__name" href={`#/t/${slugName}/${i}`}><span>{c.short || c.heading}</span><span className="tg-dim tg-small">{c.shortPlace || c.city}</span></a>
                  {crossings[i].map(o => <Change key={o} slug={o} />)}
                </div>
              </li>
            )
          })}
        </ol>

        {t.chapters.map((c, i) => {
          const ph = photo(c.image)
          const ss = sentences(c.text)
          return (
            <section key={i} id={`ch-${i}`} className="tg-chapter">
              <div className="tg-chapter__stop" style={{ color: t.color }}><span style={{ background: t.color }} />Stop {i + 1}</div>
              <h2 className="tg-h2"><span data-k={`c${i}-h`} className={active === `c${i}-h` ? 'tg-on' : ''}>{c.heading}</span></h2>
              <div className="tg-muted tg-small">{[c.place, c.when].filter(Boolean).join(' · ')}</div>
              {ph && <figure className="tg-fig"><img src={ph.src} alt="" loading="lazy" /><figcaption>{ph.author}{ph.license ? ` · ${ph.license}` : ''}</figcaption></figure>}
              <p className="tg-text">{ss.map((s, j) => <span key={j} data-k={`c${i}-${j}`} className={active === `c${i}-${j}` ? 'tg-on' : ''}>{s} </span>)}</p>
              {crossings[i].length > 0 && <div className="tg-chapter__cross">{crossings[i].map(o => <Change key={o} slug={o} />)}</div>}
              {(c.stories || []).length > 0 && (
                <div className="tg-deeper">
                  <div className="tg-eyebrow" data-k={`c${i}-m`}>Go deeper</div>
                  {(c.stories || []).map((id, j) => {
                    const st = stories[id]
                    if (!st) return null
                    const on = active === `c${i}-m${j}`
                    return (
                      <a key={id} data-k={`c${i}-m${j}`} className={'tg-media' + (on ? ' tg-media--on' : '')} href={st.url} target="_blank" rel="noreferrer">
                        <Cover st={st} />
                        <div className="tg-media__text">
                          <div className="tg-media__type">{[label(st.type), st.minutes && `${st.minutes} min`].filter(Boolean).join(' · ')}</div>
                          <div className="tg-media__title">{st.title}</div>
                          {st.source && <div className="tg-dim tg-small">{st.source}</div>}
                        </div>
                      </a>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </main>
  )
}

// A story's thumbnail, built the same way as Layered City's so the same
// animations apply (see story-icons.css): a book in a cover that swings open,
// a film in a case with a disc, a record in its sleeve, a podcast square that
// tilts, a video channel in a circle with a ring, a tour photo in a stack.
function Cover({ st }) {
  const [found, setFound] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { let on = true; findCover(st).then(u => on && u && setFound(u)); return () => { on = false } }, [st])
  const t = st.type
  const portrait = t === 'book' || t === 'movie' || t === 'tv'
  const own = st.cover || (portrait || t === 'music' || t === 'audiotour' ? found : null)
  const chan = st.channel || (t === 'podcast' || t === 'video' ? found : null)
  // Podcasts and videos show their channel's icon; everything else its own cover.
  const src = failed ? null : (t === 'podcast' || t === 'video') ? (chan || own) : (own || chan)
  const img = cls => <img className={cls} src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
  const ph = cls => <span className={'story-item__icon--placeholder ' + cls} style={t === 'video' ? { borderRadius: '50%' } : t === 'podcast' ? { borderRadius: 4 } : undefined}><TypeIcon type={t} /></span>
  if (t === 'book') return (
    <span className="story-item__icon-book">
      <span className="story-item__icon-book__pages" aria-hidden="true" />
      <span className="story-item__icon-book__cover">{src ? img('story-item__icon-poster story-item__icon-poster--book') : ph('story-item__icon--placeholder-poster story-item__icon-poster--book')}</span>
    </span>
  )
  if (t === 'movie' || t === 'tv') return (
    <span className="story-item__icon-case">
      <span className="story-item__icon-case__disc" aria-hidden="true" />
      {src ? img('story-item__icon-poster') : ph('story-item__icon--placeholder-poster')}
    </span>
  )
  if (t === 'music') return src ? (
    <span className="story-item__icon-record">
      <span className="story-item__icon-record__vinyl" aria-hidden="true" />
      {img('story-item__icon-album')}
    </span>
  ) : ph('')
  if (t === 'audiotour') return (
    <span className="story-item__icon-tourstack">
      <span className="story-item__icon-tourstack__back story-item__icon-tourstack__back--2" aria-hidden="true" />
      <span className="story-item__icon-tourstack__back story-item__icon-tourstack__back--1" aria-hidden="true" />
      <span className="story-item__icon-tourwrap">
        {src ? img('story-item__icon-tour') : <span className="story-item__icon-tour story-item__icon-tour--placeholder"><TypeIcon type={t} /></span>}
        <span className="story-item__icon-tourwrap__flash" aria-hidden="true" />
      </span>
    </span>
  )
  if (t === 'video') return (
    <span className="story-item__icon-reel">
      {src ? img('story-item__icon-video') : ph('')}
      <span className="story-item__icon-reel__ring" aria-hidden="true" />
      <span className="story-item__icon-reel__play" aria-hidden="true" />
    </span>
  )
  return <span className="story-item__icon-viz story-item__icon-viz--podcast">{src ? img('story-item__icon-podcast') : ph('')}<span className="story-item__icon-viz__pulse" aria-hidden="true" /></span>
}

// Shown when a story has no cover image.
function TypeIcon({ type }) {
  const p = {
    podcast: 'M12 3a7 7 0 0 0-7 7v5a2 2 0 0 0 2 2h1v-6H7v-1a5 5 0 0 1 10 0v1h-1v6h1a2 2 0 0 0 2-2v-5a7 7 0 0 0-7-7z',
    book: 'M5 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H5zM19 4h-4a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h4z',
    video: 'M8 5l11 7-11 7z',
  }[type] || 'M8 5l11 7-11 7z'
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d={p} fill="#9AA1BD" /></svg>
}

const TYPE_LABEL = { podcast: 'Podcast', video: 'Video', book: 'Book', music: 'Song', movie: 'Film', tv: 'TV', audiotour: 'Audio tour' }
const label = (t) => TYPE_LABEL[t] || ''

function Change({ slug: o }) {
  const t = THREADS[o]
  return (
    <a className="tg-change" href={`#/t/${o}`}>
      <span className="tg-change__dot" style={{ background: t.color }} />Change for {listTitle(t)}
    </a>
  )
}

// ── Player ──────────────────────────────────────────────────────────
// One audio element plays a thread's narration a segment at a time:
// segment 0 is the title and intro (with the chime mixed in when that file
// exists), then one segment per chapter. Sentence timings ("marks") drive the
// highlight on the page.
function usePlayer() {
  const audio = useRef(null)
  const [state, setState] = useState({ slug: null, seg: 0, playing: false, key: null })
  const cur = useRef(state); cur.current = state

  useEffect(() => { audio.current = new Audio(); audio.current.preload = 'auto' }, [])

  const start = useCallback(async (slugName, seg) => {
    const n = await loadNarration(slugName)
    const a = audio.current
    if (!n || !a || seg >= n.segments.length) { setState(s => ({ ...s, playing: false, key: null })); return }
    const sg = n.segments[seg]
    const mixed = seg === 0 && sg.chimed
    const lead = mixed ? sg.chimed.lead || 0 : 0
    a.src = `/audio/${slugName}/${mixed ? sg.chimed.file : sg.file}`
    a.ontimeupdate = () => {
      const tt = a.currentTime - lead
      let k = null
      if (tt >= 0) for (const m of sg.marks) { if (m.t <= tt + 0.05) k = m.key; else break }
      if (k !== cur.current.key) setState(s => ({ ...s, key: k }))
    }
    a.onended = () => start(slugName, seg + 1)
    setState({ slug: slugName, seg, playing: true, key: lead ? null : sg.marks[0]?.key || null })
    store('tg-last', { slug: slugName, seg })
    a.play().catch(() => setState(s => ({ ...s, playing: false })))
    if ('mediaSession' in navigator) {
      const t = THREADS[slugName]
      navigator.mediaSession.metadata = new MediaMetadata({ title: seg ? t.chapters[seg - 1].heading : t.title, artist: 'Tangents', album: t.title, artwork: cover(slugName) ? [{ src: cover(slugName).src }] : [] })
      navigator.mediaSession.setActionHandler('nexttrack', () => start(slugName, seg + 1))
      navigator.mediaSession.setActionHandler('previoustrack', () => start(slugName, Math.max(0, seg - 1)))
    }
  }, [])

  return {
    ...state,
    play: (slugName, seg = 0) => start(slugName, seg),
    pause: () => { audio.current?.pause(); setState(s => ({ ...s, playing: false })) },
    resume: () => { audio.current?.play().then(() => setState(s => ({ ...s, playing: true }))).catch(() => {}) },
    skip: (d) => { const s = cur.current; if (s.slug) start(s.slug, Math.max(0, s.seg + d)) },
    stop: () => { audio.current?.pause(); setState({ slug: null, seg: 0, playing: false, key: null }) },
  }
}

function PlayerBar({ player }) {
  const t = THREADS[player.slug]
  const where = player.seg === 0 ? 'Introduction' : t.chapters[player.seg - 1]?.short || ''
  return (
    <div className="tg-player">
      <span className="tg-bar" style={{ background: t.color }} />
      <a className="tg-player__text" href={`#/t/${player.slug}${player.seg ? `/${player.seg - 1}` : ''}`}>
        <div className="tg-player__title">{t.title}</div>
        <div className="tg-muted tg-small">{player.seg ? `Stop ${player.seg} · ` : ''}{where}</div>
      </a>
      <button className="tg-icon" aria-label="Previous stop" onClick={() => player.skip(-1)}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 5L8 12l10 7zM6 5v14" fill="#EEF0F7" stroke="#EEF0F7" strokeWidth="2" /></svg></button>
      <button className="tg-play" aria-label={player.playing ? 'Pause' : 'Play'} onClick={() => (player.playing ? player.pause() : player.resume())}>
        {player.playing
          ? <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" fill="#0F1530" /><rect x="14" y="5" width="4" height="14" fill="#0F1530" /></svg>
          : <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z" fill="#0F1530" /></svg>}
      </button>
      <button className="tg-icon" aria-label="Next stop" onClick={() => player.skip(1)}><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5l10 7-10 7zM18 5v14" fill="#EEF0F7" stroke="#EEF0F7" strokeWidth="2" /></svg></button>
    </div>
  )
}
