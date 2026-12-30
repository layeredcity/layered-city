// The Account tab, the sign-in sheet, and the Save button.
import { useEffect, useState } from 'react'
import { useAccount } from '../utils/account'
import { repoImage } from '../utils/covers'
import { remote } from '../utils/remote'

// Sign in with Apple is set up in Firebase (Services ID com.LayeredCity.web).
const APPLE_ON = true

const Bookmark = ({ filled }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round"><path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4.4-6.5 4.4v-16a1 1 0 0 1 1-1z" /></svg>
)

// The signed-in person's photo, when their sign-in shared one (Google does;
// Apple and email links don't). Anyone without one gets `fallback`, the
// usual person icon. If the picture fails to load, the fallback comes back.
export function Avatar({ fallback = null, className = 'avatar' }) {
  const acct = useAccount()
  const url = acct?.user?.photoURL
  const [broken, setBroken] = useState('')
  if (!url || broken === url) return fallback
  return <img className={className} src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(url)} />
}

// `item` is what gets saved (see utils/account.jsx). `variant` picks the look:
// 'pill' (light pill with a label, for dark photo headers), 'icon' (round
// icon button, for story and landmark headers).
export function SaveButton({ item, variant = 'icon', className = '' }) {
  const acct = useAccount()
  if (!acct?.on || !item) return null
  const on = acct.isSaved(item.key)
  const label = on ? 'Saved' : 'Save'
  return (
    <button type="button" className={`save-btn save-btn--${variant}${on ? ' is-on' : ''} ${className}`} aria-pressed={on} aria-label={on ? 'Remove from saved' : 'Save'}
      onClick={e => { e.stopPropagation(); acct.toggle(item) }}>
      <Bookmark filled={on} />
      {variant === 'pill' && <span>{label}</span>}
    </button>
  )
}

const AppleLogo = () => <svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.73-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.87-.76-1.47.02-2.83.86-3.59 2.18-1.53 2.66-.39 6.6 1.1 8.75.73 1.05 1.6 2.24 2.73 2.2 1.1-.05 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.46-.03-.01-2.3-.88-2.32-3.5zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.65-1.05 1.68-.92 2.67.97.08 1.96-.49 2.56-1.22z" /></svg>
const GoogleLogo = () => <svg viewBox="0 0 24 24"><path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.33-.17-1.96H12v3.7h5.4a4.62 4.62 0 0 1-2 3.03v2.52h3.24c1.9-1.75 2.96-4.32 2.96-7.29z" /><path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.63-2.43l-3.24-2.52c-.9.6-2.04.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.6A10 10 0 0 0 12 22z" /><path fill="#FBBC05" d="M6.4 13.89a6 6 0 0 1 0-3.78v-2.6H3.06a10 10 0 0 0 0 8.98l3.34-2.6z" /><path fill="#EA4335" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.94 5.51l3.34 2.6C7.19 7.74 9.4 5.98 12 5.98z" /></svg>

function SignInOptions({ compact }) {
  const acct = useAccount()
  const [email, setEmail] = useState('')
  const [emailOpen, setEmailOpen] = useState(false)
  // Load Firebase now, so a Google or Apple tap can open its pop-up at once.
  const warm = acct?.warm
  useEffect(() => { warm?.() }, [warm])
  const [sent, setSent] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const send = async e => {
    e.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email)) { setErr('Please enter a valid email address.'); return }
    setBusy(true); setErr('')
    try { await acct.sendEmailLink(email.trim()); setSent(email.trim()) } catch { setErr('Couldn’t send the link. Please check the address and try again.') }
    setBusy(false)
  }
  if (sent) return (
    <div className="signin__sent">
      <p><strong>Check your email.</strong> We sent a sign-in link to {sent}. Open it on this device to finish signing in.</p>
      <button type="button" className="signin__text-btn" onClick={() => { setSent(''); setEmailOpen(true) }}>Use a different address</button>
    </div>
  )
  return (
    <div className={'signin__options' + (compact ? ' signin__options--compact' : '')}>
      {APPLE_ON && <button type="button" className="signin__btn signin__btn--apple" onClick={() => acct.signInWith('apple')}><AppleLogo />Continue with Apple</button>}
      <button type="button" className="signin__btn signin__btn--google" onClick={() => acct.signInWith('google')}><GoogleLogo />Continue with Google</button>
      {emailOpen ? (
        <form className="signin__email" onSubmit={send}>
          <input type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} autoFocus aria-label="Email address" />
          <button type="submit" className="signin__btn signin__btn--email" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
        </form>
      ) : (
        <button type="button" className="signin__btn signin__btn--email" onClick={() => setEmailOpen(true)}>Continue with email</button>
      )}
      {(err || acct.error) && <p className="signin__error">{err || acct.error}</p>}
    </div>
  )
}

// The sheet that appears when someone taps Save before signing in.
export function SignInSheet() {
  const acct = useAccount()
  if (!acct?.on || !acct.sheet || acct.user) return null
  const what = acct.sheet.pending?.title
  return (
    <div className="signin-overlay" onClick={acct.closeSignIn}>
      <div className="signin" role="dialog" aria-label="Sign in" onClick={e => e.stopPropagation()}>
        <button type="button" className="signin__close" onClick={acct.closeSignIn} aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" /></svg>
        </button>
        <h2 className="signin__title">Sign in to save</h2>
        <p className="signin__lead">{what ? <>Sign in to save {what} and find it again in your account.</> : 'Sign in to save cities, threads, and anything in them.'}</p>
        <SignInOptions compact />
        <p className="signin__fine">We use your account only to keep your saved list. No emails unless you ask for a sign-in link.</p>
      </div>
    </div>
  )
}

// Saved lists, in the order the city page lists its sections.
// The picture for a saved item. Covers and posters copied into the site are
// looked up fresh by ID, and a site path saved on the website gets the full
// address, so the same saved list shows its pictures in the app too.
function thumbOf(it) {
  if (it.type === 'story') {
    const own = repoImage('story', it.id) || repoImage('artwork', it.id)
    if (own) return own
  }
  if (!it.img) return ''
  return it.img.startsWith('/') ? remote(it.img) : it.img
}

const GROUPS = [
  ['city', 'Cities'], ['thread', 'Threads'], ['landmark', 'Landmarks'],
  ['book', 'Books'], ['movie', 'Movies'], ['tv', 'TV'], ['music', 'Music'], ['podcast', 'Podcasts'],
  ['video', 'Videos'], ['audiotour', 'Tours'], ['other', 'Other'],
]
// Items saved before mediaType was stored carry only a label in `sub`.
const LABEL_TYPE = { Book: 'book', Movie: 'movie', TV: 'tv', Song: 'music', Podcast: 'podcast', Video: 'video', 'Audio tour': 'audiotour' }
const groupOf = it => {
  if (it.type !== 'story') return it.type
  const t = it.mediaType || LABEL_TYPE[it.sub]
  return GROUPS.some(([g]) => g === t) ? t : 'other'
}

// The Account tab: sign-in options, or the saved list with sign out and
// delete. `onOpen(item)` opens a saved thing.
export function AccountPage({ onOpen }) {
  const acct = useAccount()
  const [confirm, setConfirm] = useState(false)
  const [delErr, setDelErr] = useState('')
  if (!acct?.on) return null
  if (!acct.ready) return <div className="account"><p className="account__p">Loading…</p></div>
  if (!acct.user) return (
    <div className="account">
      <h2 className="account__heading">Your account</h2>
      <p className="account__p">Sign in to save cities, threads, and the places and stories in them. Your saved list shows up here, on the website and in the app.</p>
      <SignInOptions />
    </div>
  )
  const items = Object.values(acct.saved).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
  const u = acct.user
  return (
    <div className="account">
      <div className="account__who">
        <Avatar className="account__avatar" />
        <div className="account__name">{u.displayName || u.email || 'Signed in'}</div>
        {u.displayName && u.email && <div className="account__email">{u.email}</div>}
      </div>
      {items.length === 0 && (
        <p className="account__p account__empty">Nothing saved yet. Tap <span className="account__inline-icon"><Bookmark /></span> on a city, a thread, or anything in them to keep it here.</p>
      )}
      {GROUPS.map(([g, heading]) => {
        const list = items.filter(it => groupOf(it) === g)
        if (!list.length) return null
        return (
          <section key={g} className="account__group">
            <h3 className="account__group-heading">{heading}</h3>
            {list.map(it => (
              <div key={it.key} className="account__item" role="link" tabIndex={0} onClick={() => onOpen(it)} onKeyDown={e => { if (e.key === 'Enter') onOpen(it) }}>
                {thumbOf(it) ? <img className="account__thumb" src={thumbOf(it)} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = 'hidden' }} /> : <span className="account__thumb account__thumb--blank" />}
                <div className="account__item-text">
                  <div className="account__item-title">{it.title}</div>
                  {(it.sub || it.cityName) && <div className="account__item-sub">{[it.sub, it.type !== 'city' && it.cityName].filter(Boolean).join(' · ')}</div>}
                </div>
                <SaveButton item={it} />
              </div>
            ))}
          </section>
        )
      })}
      <div className="account__actions">
        <button type="button" className="account__btn" onClick={() => acct.signOut()}>Sign out</button>
        {!confirm ? (
          <button type="button" className="account__btn account__btn--quiet" onClick={() => { setConfirm(true); setDelErr('') }}>Delete account</button>
        ) : (
          <div className="account__confirm">
            <p>This deletes your account and everything you’ve saved. It can’t be undone.</p>
            <div className="account__confirm-row">
              <button type="button" className="account__btn account__btn--danger" onClick={async () => { try { await acct.deleteAccount(); setConfirm(false) } catch (e) { setDelErr(e.message || 'Couldn’t delete the account. Please try again.') } }}>Delete my account</button>
              <button type="button" className="account__btn" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
            {delErr && <p className="signin__error">{delErr}</p>}
          </div>
        )}
      </div>
    </div>
  )
}
