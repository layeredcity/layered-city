// Touch replacement for :hover (see touchHover in vite.config.js). While a
// finger rests on the page, the touched element and its ancestors get
// .is-pressed, so rows show their hover state as feedback. It comes off when
// the finger lifts (after a moment, so a tap still shows it) or moves enough
// to be a scroll.
const MOVE = 10
let pressed = []
let start = null
let timer = 0

function clear() {
  clearTimeout(timer)
  pressed.forEach(el => el.classList.remove('is-pressed'))
  pressed = []
}

export function installPressed() {
  if (typeof window === 'undefined' || window.matchMedia('(hover: hover)').matches) return
  document.addEventListener('touchstart', e => {
    clear()
    const t = e.touches[0]
    start = { x: t.clientX, y: t.clientY }
    // A short wait, so a quick flick to scroll doesn't flash the row.
    timer = setTimeout(() => {
      for (let el = e.target; el && el !== document.body; el = el.parentElement) {
        if (el.classList) { el.classList.add('is-pressed'); pressed.push(el) }
      }
    }, 70)
  }, { passive: true })
  document.addEventListener('touchmove', e => {
    if (!start) return
    const t = e.touches[0]
    if (Math.abs(t.clientX - start.x) > MOVE || Math.abs(t.clientY - start.y) > MOVE) { start = null; clear() }
  }, { passive: true })
  const end = () => { start = null; const mine = pressed; setTimeout(() => { if (pressed === mine) clear() }, 250) }
  document.addEventListener('touchend', end, { passive: true })
  document.addEventListener('touchcancel', () => { start = null; clear() }, { passive: true })
  window.addEventListener('scroll', clear, { passive: true, capture: true })
}
