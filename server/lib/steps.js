// The stops of a trip, in day order.

const num = (v) => (v == null || v === '' ? NaN : Number(v))
const located = (p) => {
  const lat = num(p?.lat), lng = num(p?.lng)
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

/**
 * Days in trip order, places in the order of their day. A place met twice in a row is one stop.
 * Places on no day come last with planned:false, because their position in the route is unknown.
 */
function tripSteps(days = [], places = []) {
  const byId = new Map(places.map((p) => [String(p.id), p]))
  const used = new Set()
  const steps = []
  let skipped = 0
  const ordered = days
    .map((d, i) => ({ d, n: d.day_number ?? i + 1 }))
    .sort((a, b) => a.n - b.n || String(a.d.date ?? '').localeCompare(String(b.d.date ?? '')))
  for (const { d, n } of ordered) {
    const list = [...(d.assignments ?? [])]
      .map((a, i) => ({ a, o: a.order_index ?? i }))
      .sort((x, y) => x.o - y.o)
    for (const { a } of list) {
      const placeId = String(a.place_id ?? a.place?.id)
      const place = { ...byId.get(placeId), ...a.place }
      used.add(placeId)
      const at = located(place)
      if (!at) { skipped++; continue }
      const previous = steps.at(-1)
      if (previous && previous.place === placeId) { previous.until = d.date ?? previous.until; continue }
      steps.push({ key: `a${a.id}`, place: placeId, name: String(place.name ?? ''), ...at, day: n, date: d.date ?? null, until: d.date ?? null, planned: true })
    }
  }
  for (const p of places) {
    if (used.has(String(p.id))) continue
    const at = located(p)
    if (!at) { skipped++; continue }
    steps.push({ key: `p${p.id}`, place: String(p.id), name: String(p.name ?? ''), ...at, day: null, date: null, until: null, planned: false })
  }
  return { steps, skipped }
}

/** GPX tracks TREK keeps on places (`route_geometry`: JSON list of [lat, lng, ...]). */
function tripTracks(places = []) {
  const tracks = []
  for (const p of places) {
    if (!p.route_geometry) continue
    let line = p.route_geometry
    if (typeof line === 'string') { try { line = JSON.parse(line) } catch { continue } }
    if (!Array.isArray(line)) continue
    const points = line.filter((c) => Array.isArray(c) && located({ lat: c[0], lng: c[1] })).map((c) => ({ lat: Number(c[0]), lng: Number(c[1]), t: null }))
    if (points.length > 1) tracks.push(points)
  }
  return tracks
}

module.exports = { tripSteps, tripTracks }
