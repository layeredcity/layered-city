// Light or dark (html.theme-dark, set in index.html). Maps pick their style
// from it, and switch when the device's setting changes.
export const isDark = () => document.documentElement.classList.contains('theme-dark')

// The dark map is Mapbox's navy night style, close to our royal blue.
export const mapStyle = light => (isDark() ? 'mapbox://styles/mapbox/navigation-night-v1' : light)

export function onThemeChange(cb) {
  let dark = isDark()
  const obs = new MutationObserver(() => {
    if (isDark() !== dark) { dark = isDark(); cb(dark) }
  })
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  return () => obs.disconnect()
}
