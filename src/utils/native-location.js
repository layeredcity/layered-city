// In the iOS app, the map's "where am I" button goes through the native
// Geolocation plugin instead of the web view's own location API. iOS asks the
// usual question once, under the app's name; the web view's API would ask a
// second time, naming the page's address ("localhost"), on every launch.
import { Capacitor } from '@capacitor/core'

export async function installNativeLocation() {
  if (!Capacitor.isNativePlatform() || !navigator.geolocation) return
  const { Geolocation } = await import('@capacitor/geolocation')
  const toPosition = p => ({ coords: p.coords, timestamp: p.timestamp })
  const toError = e => ({ code: /denied|permission/i.test(e?.message || '') ? 1 : 2, message: e?.message || 'Location unavailable', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 })
  const watches = new Map()
  let next = 1
  const geo = {
    getCurrentPosition(ok, fail, opts) {
      Geolocation.getCurrentPosition(opts).then(p => ok(toPosition(p)), e => fail?.(toError(e)))
    },
    watchPosition(ok, fail, opts) {
      const id = next++
      Geolocation.watchPosition(opts || {}, (p, e) => { if (e) fail?.(toError(e)); else if (p) ok(toPosition(p)) })
        .then(cid => { if (watches.has(id)) watches.set(id, cid); else Geolocation.clearWatch({ id: cid }) })
      watches.set(id, null)
      return id
    },
    clearWatch(id) {
      const cid = watches.get(id); watches.delete(id)
      if (cid) Geolocation.clearWatch({ id: cid })
    },
  }
  try { Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true }) } catch {}
  // Mapbox checks permission through the Permissions API first; answer for
  // geolocation from the native plugin so it never falls back to the web one.
  if (navigator.permissions?.query) {
    const query = navigator.permissions.query.bind(navigator.permissions)
    navigator.permissions.query = async desc => {
      if (desc?.name !== 'geolocation') return query(desc)
      const s = await Geolocation.checkPermissions().catch(() => null)
      const state = s?.location === 'granted' ? 'granted' : s?.location === 'denied' ? 'denied' : 'prompt'
      return { state, onchange: null, addEventListener() {}, removeEventListener() {} }
    }
  }
}
