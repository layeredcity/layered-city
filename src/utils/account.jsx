// Accounts and saved things.
//
// Sign-in (Google, Apple, or an emailed link) and the list of saved cities,
// threads, and items live in Firebase: Firebase Auth for the account, and one
// Firestore document per person (users/<uid>) holding a `saved` map. The
// rules in firestore.rules let each person read and write only their own
// document.
//
// Everything here is off until the Firebase settings (VITE_FIREBASE_*) exist,
// so the site works the same without them. Firebase itself is loaded only when
// it's needed, to keep it out of the first download.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { skipStats } from './analytics'
import { IS_NATIVE } from './remote'

// Firebase's web settings. These are public by design (they're in every
// visitor's browser); access is controlled by firestore.rules.
const CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAfDu9J7ykD4delw7M8TPVMlY310Kdy0QU',
  // On layeredcity.com, sign-in runs through our own domain (public/_redirects
  // passes /__/auth/ through to Firebase), so Google and Apple name
  // layeredcity.com instead of the firebaseapp.com address. Elsewhere
  // (previews, the app) it uses Firebase's address directly.
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || (typeof location !== 'undefined' && location.hostname === 'layeredcity.com' ? 'layeredcity.com' : 'layered-city-23c8f.firebaseapp.com'),
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'layered-city-23c8f',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:315238947012:web:5ce0c148a4ab8598475191',
}
// Preview: accounts show only for visitors who open the site once with
// ?accounts=1 (?accounts=0 turns it off again), until ACCOUNTS_LIVE is true.
const ACCOUNTS_LIVE = true
const PREVIEW = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get('accounts')
    if (q === '1') localStorage.setItem('lc-accounts', '1')
    if (q === '0') localStorage.removeItem('lc-accounts')
    return localStorage.getItem('lc-accounts') === '1'
  } catch { return false }
})()
// In the iOS app, Apple and Google sign-in use their own sign-in screens through the
// FirebaseAuthentication plugin, which hands back a credential that the
// JavaScript SDK signs in with (skipNativeAuth in capacitor.config.json).
const NATIVE_READY = true
export const ACCOUNTS_ON = (ACCOUNTS_LIVE || PREVIEW) && (!IS_NATIVE || NATIVE_READY)

const EMAIL_KEY = 'lc-signin-email'
const LINK_RETURN = 'https://layeredcity.com/account'
// From the app, the emailed link opens layeredcity.com/app-signin, which hands
// it to the app as layeredcity://signin?… (see AppSigninPage in App.jsx).
const APP_LINK_RETURN = 'https://layeredcity.com/app-signin'

let fb = null
let userListener = null // set by AccountProvider
async function firebase() {
  if (fb) return fb
  const [{ initializeApp }, authMod, fsMod] = await Promise.all([
    import('firebase/app'), import('firebase/auth'), import('firebase/firestore'),
  ])
  const app = initializeApp(CONFIG)
  // initializeAuth rather than getAuth: getAuth can hang inside an app's web
  // view, and this names the storage and popup handling explicitly.
  const auth = authMod.initializeAuth(app, {
    persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence],
    ...(IS_NATIVE ? {} : { popupRedirectResolver: authMod.browserPopupRedirectResolver }),
  })
  const db = fsMod.getFirestore(app)
  fb = { auth, db, a: authMod, f: fsMod }
  authMod.onAuthStateChanged(auth, u => userListener?.(u))
  return fb
}

const Ctx = createContext(null)
export const useAccount = () => useContext(Ctx)

// A saved item carries enough to list it without loading anything else:
// { key, type: 'city' | 'thread' | 'story' | 'landmark', id, title, sub?,
//   img?, cityId?, cityName?, savedAt }
export function AccountProvider({ children }) {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(!ACCOUNTS_ON)
  const [saved, setSaved] = useState({})
  const [sheet, setSheet] = useState(null) // null | { pending?: item }
  const [error, setError] = useState('')
  const [lastSaved, setLastSaved] = useState(null) // { key, at } of the last thing saved here
  const pendingRef = useRef(null)

  // Start Firebase when the page loads only for someone who has signed in
  // before (or is finishing an email link), so everyone else never downloads it.
  useEffect(() => {
    userListener = u => { setUser(u); setReady(true) }
    return () => { userListener = null }
  }, [])
  useEffect(() => {
    if (!ACCOUNTS_ON) return
    const finishing = /[?&](apiKey|oobCode)=/.test(window.location.search)
    let hadSession = false
    try { hadSession = localStorage.getItem('lc-signed-in') === '1' } catch { /* private mode */ }
    if (!hadSession && !finishing) { setReady(true); return }
    firebase().then(async ({ auth }) => {
      if (finishing) {
        const err = await finishEmailLink(window.location.href)
        if (err) setError(err)
        window.history.replaceState({}, '', window.location.pathname)
      }
      await auth.authStateReady()
      setReady(true)
    }).catch(() => setReady(true))
  }, [])

  // In the app, an emailed sign-in link comes back as layeredcity://signin?…
  useEffect(() => {
    if (!ACCOUNTS_ON || !IS_NATIVE) return
    let handle
    import('@capacitor/app').then(({ App }) => App.addListener('appUrlOpen', async ({ url }) => {
      if (!/^layeredcity:\/\/signin/.test(url)) return
      const err = await finishEmailLink(APP_LINK_RETURN + url.slice(url.indexOf('?')))
      setError(err || '')
    })).then(h => { handle = h }).catch(() => {})
    return () => { handle?.remove?.() }
  }, [])

  // Signed in: follow the person's saved list.
  useEffect(() => {
    if (!user) { setSaved({}); return }
    try { localStorage.setItem('lc-signed-in', '1') } catch { /* */ }
    let unsub = () => {}
    firebase().then(({ db, f }) => {
      unsub = f.onSnapshot(f.doc(db, 'users', user.uid), snap => { const d = snap.data(); if (d?.internal) skipStats(true); setSaved(d?.saved || {}) }, () => {})
    })
    return () => unsub()
  }, [user])

  // After signing in from a Save tap, save the thing they tapped.
  const write = useCallback(async (u, item, on) => {
    const { db, f } = await firebase()
    const ref = f.doc(db, 'users', u.uid)
    if (on) await f.setDoc(ref, { saved: { [item.key]: { ...item, savedAt: Date.now() } } }, { merge: true })
    else await f.updateDoc(ref, new f.FieldPath('saved', item.key), f.deleteField())
  }, [])
  useEffect(() => {
    if (user && pendingRef.current) { const it = pendingRef.current; pendingRef.current = null; setLastSaved({ key: it.key, at: Date.now() }); write(user, it, true).catch(() => {}) }
  }, [user, write])

  const toggle = useCallback(item => {
    if (!user) { pendingRef.current = item; setError(''); setSheet({ pending: item }); return }
    const on = !saved[item.key]
    if (on) setLastSaved({ key: item.key, at: Date.now() })
    setSaved(prev => { const n = { ...prev }; if (on) n[item.key] = { ...item, savedAt: Date.now() }; else delete n[item.key]; return n })
    write(user, item, on).catch(() => {})
  }, [user, saved, write])

  // Load Firebase as soon as a sign-in screen appears, so a tap on Google or
  // Apple can open its pop-up immediately.
  const warm = useCallback(() => { if (ACCOUNTS_ON) firebase().catch(() => {}) }, [])
  useEffect(() => { if (sheet) warm() }, [sheet, warm])

  const afterSignIn = () => { setSheet(null); setError('') }
  const signInWith = useCallback(async which => {
    setError('')
    try {
      // Safari only opens a pop-up straight from the tap. Waiting for Firebase
      // to download first counts as "not from the tap", and Safari blocks the
      // sign-in window. So Firebase is loaded ahead of time (see `warm`), and
      // when it's ready the pop-up opens with nothing awaited before it.
      const { auth, a } = fb || await firebase()
      if (IS_NATIVE) {
        // Google's own sign-in screen; it returns tokens, and the JavaScript
        // SDK signs in with them so Firestore sees the same account.
        const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication')
        let cred
        if (which === 'apple') {
          const r = await FirebaseAuthentication.signInWithApple({ skipNativeAuth: true })
          cred = new a.OAuthProvider('apple.com').credential({ idToken: r.credential?.idToken, rawNonce: r.credential?.nonce })
        } else {
          const r = await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true })
          cred = a.GoogleAuthProvider.credential(r.credential?.idToken, r.credential?.accessToken)
        }
        await a.signInWithCredential(auth, cred)
        afterSignIn()
        return
      }
      const provider = which === 'apple' ? new a.OAuthProvider('apple.com') : new a.GoogleAuthProvider()
      if (which === 'apple') { provider.addScope('email'); provider.addScope('name') }
      await a.signInWithPopup(auth, provider)
      afterSignIn()
    } catch (e) {
      const msg = String(e?.message || e || '')
      if (e?.code !== 'auth/popup-closed-by-user' && e?.code !== 'auth/cancelled-popup-request' && !/cancel/i.test(msg)) setError(friendly(e))
    }
  }, [])
  const sendEmailLink = useCallback(async email => {
    setError('')
    const { auth, a } = await firebase()
    await a.sendSignInLinkToEmail(auth, email, { url: IS_NATIVE ? APP_LINK_RETURN : LINK_RETURN, handleCodeInApp: true })
    try { localStorage.setItem(EMAIL_KEY, email) } catch { /* */ }
  }, [])
  const signOut = useCallback(async () => {
    const { auth, a } = await firebase()
    await a.signOut(auth)
    if (IS_NATIVE) import('@capacitor-firebase/authentication').then(({ FirebaseAuthentication }) => FirebaseAuthentication.signOut()).catch(() => {})
    try { localStorage.removeItem('lc-signed-in') } catch { /* */ }
  }, [])
  // Deleting the account removes the saved list first, then the account.
  // Firebase asks for a recent sign-in before deleting; if it's been a while,
  // the person is asked to sign in again and try once more.
  const deleteAccount = useCallback(async () => {
    const { auth, db, a, f } = await firebase()
    const u = auth.currentUser
    if (!u) return
    try {
      await f.deleteDoc(f.doc(db, 'users', u.uid))
      await a.deleteUser(u)
      try { localStorage.removeItem('lc-signed-in') } catch { /* */ }
    } catch (e) {
      if (e?.code === 'auth/requires-recent-login') throw new Error('For your security, please sign out, sign in again, and then delete your account.')
      throw e
    }
  }, [])

  const value = useMemo(() => ({
    on: ACCOUNTS_ON, ready, user, saved, error, sheet, lastSaved,
    isSaved: key => !!saved[key],
    toggle, warm, openSignIn: () => { setError(''); setSheet({}) }, closeSignIn: () => { pendingRef.current = null; setSheet(null) },
    signInWith, sendEmailLink, signOut, deleteAccount,
  }), [ready, user, saved, error, sheet, lastSaved, toggle, warm, signInWith, sendEmailLink, signOut, deleteAccount])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// Completes a sign-in from an emailed link. Returns an error message, or ''.
async function finishEmailLink(href) {
  const { auth, a } = await firebase()
  if (!a.isSignInWithEmailLink(auth, href)) return ''
  let email = ''
  try { email = localStorage.getItem(EMAIL_KEY) || '' } catch { /* */ }
  if (!email) email = window.prompt('To finish signing in, enter the email address you used.') || ''
  if (!email) return ''
  try {
    await a.signInWithEmailLink(auth, email, href)
    try { localStorage.removeItem(EMAIL_KEY) } catch { /* */ }
    return ''
  } catch (e) { return friendly(e) }
}

function friendly(e) {
  const c = e?.code || ''
  if (c === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Please allow pop-ups for this site and try again.'
  if (c === 'auth/account-exists-with-different-credential') return 'You already have an account with this email address. Please sign in the way you did before.'
  if (c === 'auth/invalid-action-code' || c === 'auth/expired-action-code') return 'That sign-in link has expired or was already used. Please request a new one.'
  if (c === 'auth/network-request-failed') return 'Couldn’t reach the sign-in service. Please check your connection and try again.'
  return 'Something went wrong signing in. Please try again.'
}
