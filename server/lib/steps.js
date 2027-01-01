// The stops of a trip, in day order.
const { meters } = require('./track.js')

const num = (v) => (v == null || v === '' ? NaN : Number(v))
const located = (p) => {
  const lat = num(p?.lat), lng = num(p?.lng)
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null
}

/**
 * Days in trip order, places in the order of their day. A place met twice in a row is one stop.
 * Places on no day come last with planned:false, because their position in the route is unknown.
 * `by` is the transport to the next stop, when TREK knows it. `travel` is what it takes to tell it between any two stops, for a
 * line that the user starts elsewhere.
 */
function tripSteps(days = [], places = [], reservations = []) {
  const byId = new Map(places.map((p) => [String(p.id), p]))
  const used = new Set()
  const steps = [], stays = [] // stays: what TREK says of the way in and out of each step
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
      if (previous && previous.place === placeId) { previous.until = d.date ?? previous.until; Object.assign(stays.at(-1), { out: a.leg_transport_mode, last: n }); continue }
      steps.push({ key: `a${a.id}`, place: placeId, name: String(place.name ?? ''), ...at, day: n, date: d.date ?? null, until: d.date ?? null, planned: true })
      stays.push({ in: a.incoming_leg_transport_mode, out: a.leg_transport_mode, usual: d.default_transport_mode, first: n, last: n })
    }
  }
  const booked = bookedLegs(days, reservations)
  addTransports(steps, stays, booked)
  const travel = { booked, stays: Object.fromEntries(stays.map((s, i) => [steps[i].key, [s.first, s.last, MODES[s.usual] ?? null]])) }
  for (const p of places) {
    if (used.has(String(p.id))) continue
    const at = located(p)
    if (!at) { skipped++; continue }
    steps.push({ key: `p${p.id}`, place: String(p.id), name: String(p.name ?? ''), ...at, day: null, date: null, until: null, planned: false })
  }
  return { steps, skipped, travel }
}

// Names of the page's icons (src/icons.js) for TREK's bookings and its ways to travel.
const BOOKED = { flight: 'plane', train: 'train', bus: 'bus', car: 'car', taxi: 'car', bicycle: 'bike', cruise: 'boat', ferry: 'boat', cable_car: 'cablecar', transit: 'tram', transport_other: 'other' }
const MODES = { driving: 'car', walking: 'walk', cycling: 'bike' }

/** The legs of the transport bookings that say where they go from and to, a flight with a stop giving one for each part. */
function bookedLegs(days, reservations) {
  const dayOf = new Map(days.map((d, i) => [String(d.id), d.day_number ?? i + 1]))
  return reservations.filter((r) => BOOKED[r.type] && r.status !== 'cancelled').flatMap((r) => {
    const ends = [...(r.endpoints ?? [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map(located)
    if (ends.length < 2 || ends.includes(null)) return []
    const pairs = ends.slice(1).map((to, i) => [ends[i], to])
    if (pairs.length > 1) pairs.push([ends[0], ends.at(-1)])
    const from = dayOf.get(String(r.day_id)), to = dayOf.get(String(r.end_day_id)) ?? from
    return pairs.map(([a, b]) => ({ a, b, by: BOOKED[r.type], from, to }))
  })
}
/** A booking between the surroundings of both stops comes first, then the way to travel chosen in TREK for this leg, then for the day. */
function addTransports(steps, stays, booked) {
  steps.forEach((s, i) => {
    const next = steps[i + 1], here = stays[i], there = stays[i + 1]
    s.by = null
    if (!next) return
    const limit = Math.min(120000, meters(s, next) * .35) // an airport can be far from its town
    let best = null
    for (const r of booked) {
      if (r.from != null && (r.to < here.first || r.from > there.last)) continue
      const a = meters(r.a, s), b = meters(r.b, next)
      if (a < limit && b < limit && (!best || a + b < best.far)) best = { by: r.by, far: a + b }
    }
    s.by = best?.by ?? MODES[here.out ?? there.in ?? there.usual] ?? null
  })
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
