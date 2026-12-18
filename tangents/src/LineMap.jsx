import { useEffect, useRef } from 'react'
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'

const TOKEN = import.meta.env.VITE_MAPBOX_TOKEN
if (TOKEN) mapboxgl.accessToken = TOKEN

// The thread drawn as a transit line: its stops in order, joined in the
// thread's color, on a globe so a line can cross oceans. `active` is the
// chapter being read (or -1 for the intro); the map flies to it.
export default function LineMap({ chapters, color, active, onStop }) {
  const box = useRef(null)
  const map = useRef(null)
  const ready = useRef(false)
  const onStopRef = useRef(onStop); onStopRef.current = onStop

  const pts = chapters.map(c => [c.lon, c.lat])

  useEffect(() => {
    if (!TOKEN || !box.current) return
    const m = new mapboxgl.Map({
      container: box.current,
      style: 'mapbox://styles/mapbox/dark-v11',
      projection: 'globe',
      attributionControl: false,
      cooperativeGestures: true,
      bounds: bounds(pts),
      fitBoundsOptions: { padding: 40 },
    })
    m.addControl(new mapboxgl.AttributionControl({ compact: true }))
    map.current = m
    m.on('style.load', () => {
      m.setFog({ color: '#0F1530', 'high-color': '#161E42', 'space-color': '#0F1530', 'horizon-blend': 0.06, 'star-intensity': 0 })
      m.addSource('line', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: pts } } })
      m.addLayer({ id: 'line', type: 'line', source: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 4 } })
      m.addSource('stops', { type: 'geojson', data: stops(pts, active) })
      m.addLayer({ id: 'stops', type: 'circle', source: 'stops', paint: {
        'circle-radius': ['case', ['get', 'on'], 9, 6],
        'circle-color': ['case', ['get', 'on'], color, '#0F1530'],
        'circle-stroke-color': ['case', ['get', 'on'], '#EEF0F7', color],
        'circle-stroke-width': 3,
      } })
      m.addLayer({ id: 'labels', type: 'symbol', source: 'stops', layout: {
        'text-field': ['get', 'name'], 'text-size': 12, 'text-offset': [0, 1.3], 'text-anchor': 'top',
        'text-font': ['DIN Pro Medium', 'Arial Unicode MS Regular'],
      }, paint: { 'text-color': '#EEF0F7', 'text-halo-color': '#0F1530', 'text-halo-width': 1.5 } })
      m.on('click', 'stops', e => onStopRef.current?.(e.features[0].properties.i))
      m.on('mouseenter', 'stops', () => { m.getCanvas().style.cursor = 'pointer' })
      m.on('mouseleave', 'stops', () => { m.getCanvas().style.cursor = '' })
      ready.current = true
    })
    return () => { ready.current = false; m.remove() }
  }, [chapters, color])

  useEffect(() => {
    const m = map.current
    if (!m || !ready.current) return
    m.getSource('stops')?.setData(stops(pts, active))
    if (active >= 0 && pts[active]) m.flyTo({ center: pts[active], zoom: Math.min(chapters[active].zoom || 5, 5), duration: 2200, essential: true })
    else m.fitBounds(bounds(pts), { padding: 40, duration: 1500 })
  }, [active])

  if (!TOKEN) return null
  return <div ref={box} className="tg-map" />

  function stops(p, on) {
    return { type: 'FeatureCollection', features: p.map((c, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { i, on: i === on, name: chapters[i].shortPlace || chapters[i].city } })) }
  }
}

function bounds(p) {
  const b = new mapboxgl.LngLatBounds(p[0], p[0])
  p.forEach(c => b.extend(c))
  return b
}
