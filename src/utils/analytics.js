// Privacy-friendly pageview counting with GoatCounter (no cookies, no
// personal data), at layeredcity.goatcounter.com. Set GOATCOUNTER_CODE to '' to turn it off.
const GOATCOUNTER_CODE = 'layeredcity'

let loading = null
function load() {
  if (!GOATCOUNTER_CODE || typeof document === 'undefined') return null
  if (loading) return loading
  // No automatic count: the app reports each page itself, since it changes
  // pages without reloading.
  window.goatcounter = { no_onload: true }
  loading = new Promise(resolve => {
    const s = document.createElement('script')
    s.async = true
    s.src = 'https://gc.zgo.at/count.js'
    s.dataset.goatcounter = `https://${GOATCOUNTER_CODE}.goatcounter.com/count`
    s.onload = resolve
    document.head.appendChild(s)
  })
  return loading
}

// This device is left out of the counts when it has skipgc in localStorage
// (GoatCounter's own switch, which count.js also checks). It is set by
// visiting any page with ?nostats (undo with ?stats), and on signing in to an
// account marked internal.
export function skipStats(on) {
  try { on ? localStorage.setItem('skipgc', 't') : localStorage.removeItem('skipgc') } catch { /* */ }
}
const skipped = () => { try { return localStorage.getItem('skipgc') === 't' } catch { return false } }
if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search)
  if (q.has('nostats')) skipStats(true)
  else if (q.has('stats')) skipStats(false)
}

let last = null, timer = null
// Waits a moment before counting, so a page that changes its address first and
// its title a render later (opening a thread) is counted once, with its own title.
export function trackPageview() {
  if (!GOATCOUNTER_CODE || location.hostname !== 'layeredcity.com' || skipped()) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    const path = location.pathname
    if (path === last) return
    last = path
    load()?.then(() => window.goatcounter?.count?.({ path, title: document.title }))
  }, 600)
}
