// A recorded route, cleaned for drawing. Shared by the server (Dawarich) and the page (GPX).
// Input: runs of {lat, lng, t} with t in seconds or null. Output: [{ m: 'g'|'f', p: [[lat, lng], ...] }]
// where 'g' is ground travel and 'f' a flight, reduced to its two ends.

const GAP_SECONDS = 15 * 60
const GAP_METERS = 500 // a pause longer than GAP_SECONDS that ends this far away was not recorded
const GAP_METERS_UNTIMED = 5000
const FLIGHT_SPEED = 97 // m/s, about 350 km/h: above any train in service on a recording's average
const FLIGHT_MIN_METERS = 80000
const TOLERANCE = 8 // metres
const MAX_POINTS = 20000

const RAD = Math.PI / 180
function meters(a, b) {
  const dLat = (b.lat - a.lat) * RAD, dLng = (b.lng - a.lng) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** Douglas-Peucker without recursion, on [x, y] pairs. */
function simplify(points, tolerance) {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [ax, ay] = points[a], dx = points[b][0] - ax, dy = points[b][1] - ay
    const len2 = dx * dx + dy * dy
    let worst = tolerance * tolerance, at = -1
    for (let i = a + 1; i < b; i++) {
      const px = points[i][0] - ax, py = points[i][1] - ay
      const u = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0
      const d = (px - u * dx) ** 2 + (py - u * dy) ** 2
      if (d > worst) { worst = d; at = i }
    }
    if (at > 0) { keep[at] = 1; stack.push([a, at], [at, b]) }
  }
  return points.filter((_, i) => keep[i])
}

/** Same, on [lat, lng] with a tolerance in metres. */
function simplifyLatLng(line, tolerance) {
  if (line.length < 3) return line
  const k = 111320, c = Math.cos(line[0][0] * RAD)
  return simplify(line.map(([lat, lng]) => [lng * k * c, lat * k]), tolerance).map(([x, y]) => [y / k, x / k / c])
}

const seconds = (a, b) => (a.t != null && b.t != null ? b.t - a.t : null)
const isFlight = (d, dt) => dt != null && dt > 0 && d / dt > FLIGHT_SPEED

/** A single fix far away from both its neighbours, which are close to one another, is noise. */
function withoutSpikes(points) {
  return points.filter((p, i) => {
    const a = points[i - 1], b = points[i + 1]
    if (!a || !b) return true
    const away = Math.min(meters(a, p), meters(p, b))
    return !(away > 1000 && away > 8 * meters(a, b) && (isFlight(meters(a, p), seconds(a, p)) || a.t == null))
  })
}

function normaliseTrack(runs) {
  const out = []
  const ground = (points) => { if (points.length > 1) out.push({ m: 'g', p: points.map((p) => [p.lat, p.lng]) }) }
  const flight = (from, to) => {
    const last = out.at(-1)
    if (last?.m === 'f' && last.end === from) { last.p[1] = [to.lat, to.lng]; last.end = to; return }
    out.push({ m: 'f', p: [[from.lat, from.lng], [to.lat, to.lng]], end: to })
  }
  let before = null // last point of the previous run
  const ordered = runs
    .map((r) => ({ mode: r.mode ?? null, points: (r.points ?? r).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 85) }))
    .filter((r) => r.points.length)
    .sort((a, b) => (a.points[0].t ?? 0) - (b.points[0].t ?? 0))
  for (const run of ordered) {
    const points = withoutSpikes(run.points)
    const first = points[0], last = points.at(-1)
    if (before) {
      const d = meters(before, first)
      if (d > FLIGHT_MIN_METERS && isFlight(d, seconds(before, first))) flight(before, first)
    }
    before = last
    if (run.mode === 'flying') { flight(first, last); continue }
    let part = [first]
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], d = meters(a, b), dt = seconds(a, b)
      if (d > 1000 && isFlight(d, dt)) { ground(part); flight(a, b); part = [b]; continue }
      const gap = dt == null ? d > GAP_METERS_UNTIMED : dt > GAP_SECONDS && d > GAP_METERS
      if (gap) { ground(part); part = [b] } else part.push(b)
    }
    ground(part)
  }
  // Hops too short to be a flight are jumps in the recording.
  const kept = out.filter((s) => s.m === 'g' || meters({ lat: s.p[0][0], lng: s.p[0][1] }, { lat: s.p[1][0], lng: s.p[1][1] }) > FLIGHT_MIN_METERS)
  let tolerance = TOLERANCE
  let lines
  do {
    lines = kept.map((s) => ({ m: s.m, p: (s.m === 'f' ? s.p : simplifyLatLng(s.p, tolerance)).map(([a, b]) => [Math.round(a * 1e5) / 1e5, Math.round(b * 1e5) / 1e5]) }))
    tolerance *= 2
  } while (lines.reduce((n, s) => n + s.p.length, 0) > MAX_POINTS)
  return lines
}

module.exports = { meters, normaliseTrack, simplify }
