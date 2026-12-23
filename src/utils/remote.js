// The iOS app runs this same code from inside the app (capacitor://localhost)
// rather than from layeredcity.com. Small files ship inside the app; the big
// ones (narration, thread and landmark photos, covers) stay on the website and
// stream from there. On the website both helpers change nothing.
export const IS_NATIVE = import.meta.env.VITE_NATIVE === '1'
export const SITE = 'https://layeredcity.com'

// A root-relative path on the website, as a URL the app can load.
export const remote = p => (IS_NATIVE && typeof p === 'string' && p.startsWith('/') ? SITE + p : p)
