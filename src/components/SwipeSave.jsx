import { useRef, useState } from 'react'
import { useAccount } from '../utils/account'

// Swipe a list row to the left to save it (or unsave it), as in Mail. A red
// panel with a bookmark slides in from the right edge; letting go past the
// threshold saves and the row springs back. Swipes that start near the left
// edge are left alone, so the system's back gesture still works, and mostly
// vertical drags are left to the scroll.
const EDGE = 28        // px from the left edge reserved for "go back"
const LOCK = 10        // px of movement before deciding the direction
const SAVE_AT = 76     // px of pull that counts as a save
const MAX = 110

export default function SwipeSave({ item, children }) {
  const acct = useAccount()
  const [dx, setDx] = useState(0)
  const [anim, setAnim] = useState(false)
  const g = useRef(null)
  const swiped = useRef(false)
  if (!acct?.on || !item) return children

  const saved = acct.isSaved(item.key)
  const onTouchStart = e => {
    const t = e.touches[0]
    swiped.current = false
    g.current = t.clientX < EDGE ? null : { x: t.clientX, y: t.clientY, dir: null }
    setAnim(false)
  }
  const onTouchMove = e => {
    const s = g.current
    if (!s) return
    const t = e.touches[0]
    const mx = t.clientX - s.x, my = t.clientY - s.y
    if (!s.dir) {
      if (Math.abs(mx) < LOCK && Math.abs(my) < LOCK) return
      s.dir = Math.abs(mx) > Math.abs(my) * 1.2 && mx < 0 ? 'x' : 'y'
    }
    if (s.dir !== 'x') return
    swiped.current = true
    const pull = Math.min(0, mx)
    // Past MAX it stretches more slowly, like a rubber band.
    setDx(pull < -MAX ? -MAX - (-pull - MAX) * 0.25 : pull)
  }
  const onTouchEnd = () => {
    const s = g.current
    g.current = null
    if (!s || s.dir !== 'x') return
    if (-dx >= SAVE_AT) acct.toggle(item)
    setAnim(true)
    setDx(0)
  }
  // A swipe shouldn't also open the row.
  const onClickCapture = e => { if (swiped.current) { e.stopPropagation(); e.preventDefault(); swiped.current = false } }

  const armed = -dx >= SAVE_AT
  return (
    <div className={'swipe-save' + (saved ? ' is-saved' : '')}>
      <div className={'swipe-save__action' + (armed ? ' is-armed' : '')} style={{ width: Math.max(0, -dx) }} aria-hidden="true">
        <svg viewBox="0 0 24 24" fill={saved !== armed ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round"><path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4.4-6.5 4.4v-16a1 1 0 0 1 1-1z" /></svg>
        <span>{saved ? 'Unsave' : 'Save'}</span>
      </div>
      <div className={'swipe-save__row' + (anim ? ' is-settling' : '')} style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onClickCapture={onClickCapture}>
        {children}
      </div>
      {saved && <span className="swipe-save__mark" aria-label="Saved" />}
    </div>
  )
}
