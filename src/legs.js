// The legs of the route: the line that arrives at a step, from the step before it or from another one the user chose. Each can
// have its own look, and a label on its line: an icon, a short text or both.
import { distance, near, project, toPage } from './geo.js'

/** What a label says unless its line says otherwise. `auto`: the transport TREK knows. */
export const LABELS = { show: 'none', icon: 'auto', text: '', size: 16, own: {} }
export const LABEL_TEXT = 30 // letters
export const LOOKS = ['line', 'color', 'width', 'dash'], ON_LINE = ['show', 'icon', 'text', 'at']

// What one leg has of its own is in `route.each`, under the step it arrives at, so that it follows that step wherever it goes.
// Up to 0.11 it was in `segments` and `legs.own`, under both ends of the line. That is still read for the legs not changed since.
const pairOf = (a, b) => `${a.key}>${b.key}`
function ownOf(route, a, b) {
  const mine = route.each?.[b.key], pair = pairOf(a, b), line = route.segments[pair]
  return mine ?? { ...(line && { line }), ...route.legs.own[pair] }
}
const without = (o, test) => (Object.keys(o).some(test) ? Object.fromEntries(Object.entries(o).filter(([k]) => !test(k))) : o)
/** The route with one leg changed. A value left undefined goes back to what all the others have. */
export function withLeg(route, leg, more) {
  const mine = Object.fromEntries(Object.entries({ ...leg.own, ...more }).filter(([, v]) => v !== undefined)), old = (k) => k.endsWith(`>${leg.key}`), each = without(route.each ?? {}, (k) => k === leg.key)
  return { ...route, segments: without(route.segments, old), legs: { ...route.legs, own: without(route.legs.own, old) }, each: Object.keys(mine).length ? { ...each, [leg.key]: mine } : each }
}
/** Every leg looks like all the others again. Where they start from is not a matter of look: it stays. */
export const withSameLegs = (route) => ({ ...route, segments: {}, legs: { ...route.legs, own: {} }, each: Object.fromEntries(Object.entries(route.each ?? {}).filter(([, o]) => o.from).map(([k, o]) => [k, { from: o.from }])) })
/** What a leg has of its own, where it starts left aside. */
export const ownLooks = (leg) => [...LOOKS, ...ON_LINE].filter((k) => leg.own[k] !== undefined)
/** Forgets a step that no longer exists: its own leg, and the legs that started there go back to the step before them. */
export function withoutLegsOf(route, key) {
  const each = Object.fromEntries(Object.entries(route.each ?? {}).filter(([k]) => k !== key).map(([k, o]) => { const { from, ...rest } = o; return [k, from === key ? rest : o] }).filter(([, o]) => Object.keys(o).length))
  return { ...route, each }
}

/**
 * The legs, in the order of the steps they arrive at. `before` is the step before, `a` where the line starts: the same, unless
 * the user chose another one that is shown. A recorded route was travelled in its own order: there `a` is always the step before.
 */
export function legList({ route }, steps, travel) {
  return steps.flatMap((b, i) => {
    const before = steps[i - 1]
    if (!before?.planned || !b.planned) return []
    const from = route.each?.[b.key]?.from, chosen = from && from !== b.key ? steps.find((s) => s.key === from) : null
    const a = (route.source !== 'recorded' && chosen) || before, own = ownOf(route, a, b), look = Object.fromEntries(LOOKS.map((k) => [k, own[k] ?? route[k]]))
    return [{ key: b.key, a, b, before, own, lost: Boolean(from && !chosen), by: a === before ? a.by ?? null : travelled(travel, a, b), ...look }]
  })
}
/** How one goes from a step to any other: a booking between their surroundings, or else the usual way to travel on the day of arrival. */
function travelled(travel, a, b) {
  const here = travel?.stays[a.key], there = travel?.stays[b.key], all = [here, there].filter(Boolean)
  const first = Math.min(...all.map((s) => s[0])), last = Math.max(...all.map((s) => s[1])), limit = Math.min(120, distance(a, b) * .35)
  let best = null
  for (const r of travel?.booked ?? []) {
    if (r.from != null && (r.to < first || r.from > last)) continue
    const x = distance(r.a, a), y = distance(r.b, b)
    if (x < limit && y < limit && (!best || x + y < best.far)) best = { by: r.by, far: x + y }
  }
  return best?.by ?? there?.[2] ?? null
}

/** The label of a leg, with what it takes from all the others. `at` is null until the user moves it. */
export function labelOf(labels, leg) {
  const own = leg.own ?? {}, show = own.show ?? labels.show, chosen = own.icon ?? labels.icon, text = own.text ?? labels.text
  const words = show === 'text' || show === 'both' ? text.trim().slice(0, LABEL_TEXT) : ''
  return { show, chosen, text, at: own.at ?? null, icon: show === 'icon' || show === 'both' ? (chosen === 'auto' ? leg.by ?? 'other' : chosen) : null, words }
}

// ---- along a line ----------------------------------------------------------------------------
// A path is a list of points. `jump` on a point: nothing is drawn between the one before and it.

function lengths(path) {
  let sum = 0
  return path.map((p, i) => (sum += i && !p.jump ? Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0))
}
export const lengthOf = (path) => lengths(path).at(-1) ?? 0
/** How far `q` is from the path. */
export const farFrom = (path, q) => { const p = pointAt(path, closestAt(path, q)); return Math.hypot(p.x - q.x, p.y - q.y) }
/** The point at `at` of the drawn length, from 0 to 1, and the direction of the line there. */
export function pointAt(path, at) {
  const sums = lengths(path), want = Math.max(0, Math.min(1, at)) * sums.at(-1)
  let i = 1
  while (i < path.length - 1 && (sums[i] < want || sums[i] === sums[i - 1])) i++
  const a = path[i - 1], b = path[i], d = sums[i] - sums[i - 1] || 1, f = Math.max(0, Math.min(1, (want - sums[i - 1]) / d))
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, dx: (b.x - a.x) / d, dy: (b.y - a.y) / d }
}
/** Where on the path, from 0 to 1, it comes closest to `q`. */
export function closestAt(path, q) {
  const sums = lengths(path), total = sums.at(-1) || 1
  let best = Infinity, at = .5
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = sums[i] - sums[i - 1]
    if (!d) continue
    const f = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / (d * d))), far = Math.hypot(a.x + (b.x - a.x) * f - q.x, a.y + (b.y - a.y) * f - q.y)
    if (far < best) { best = far; at = (sums[i - 1] + d * f) / total }
  }
  return at
}

// ---- a recorded route, leg by leg ------------------------------------------------------------

const found = new WeakMap() // recording -> { steps, legs }: looked for once, not at every drawing
/**
 * Which part of a recording is each leg: { flight: run } or { from: [run, point], to: [run, point] }, or nothing where the
 * recording does not go. A recording knows no steps: they are looked for along it, in their order.
 */
function partsOf(recorded, legs, flights) {
  const id = `${flights}|${legs.map((l) => `${l.key}@${l.a.lat},${l.a.lng},${l.b.lat},${l.b.lng}`).join('|')}`, known = found.get(recorded)
  if (known?.id === id) return known.parts
  const parts = new Map(), end = ([lat, lng]) => ({ lat, lng })
  if (flights) for (const l of legs) {
    const limit = Math.min(120, distance(l.a, l.b) * .35) // an airport can be far from its town
    const run = recorded.findIndex((s) => s.m === 'f' && distance(end(s.p[0]), l.a) < limit && distance(end(s.p[1]), l.b) < limit)
    if (run >= 0) parts.set(l.key, { flight: run })
  }
  const points = recorded.flatMap((s, run) => (s.m === 'g' ? s.p.map(([lat, lng], i) => ({ lat, lng, run, i, ...project(lat, lng) })) : []))
  const stops = legs.length && points.length ? [legs[0].a, ...legs.map((l) => l.b)] : []
  // The cheapest way to pass by every step in order. One far from the recording costs the same anywhere: it does not pull on the others.
  let sum = new Float64Array(points.length)
  const back = stops.map((s) => {
    const m = project(s.lat, s.lng), cap = (40 / 40075 / Math.cos(s.lat * Math.PI / 180)) ** 2, from = new Int32Array(points.length), next = new Float64Array(points.length)
    for (let i = 0, best = 0; i < points.length; i++) {
      if (sum[i] < sum[best]) best = i
      from[i] = best
      next[i] = sum[best] + Math.min(cap, (near(points[i].x, m.x) - m.x) ** 2 + (points[i].y - m.y) ** 2)
    }
    sum = next
    return from
  })
  let at = sum.reduce((a, v, i) => (v < sum[a] ? i : a), 0)
  const spots = stops.map(() => 0)
  for (let k = stops.length - 1; k >= 0; k--) { spots[k] = at; at = back[k][at] }
  legs.forEach((l, k) => {
    if (parts.has(l.key) || !points.length) return
    const a = points[spots[k]], b = points[spots[k + 1]], limit = Math.min(40, Math.max(3, distance(l.a, l.b) * .25))
    if (spots[k] < spots[k + 1] && distance(a, l.a) < limit && distance(b, l.b) < limit) parts.set(l.key, { from: [a.run, a.i], to: [b.run, b.i] })
  })
  found.set(recorded, { id, parts })
  return parts
}
/** The path each leg follows on a recorded route, for those it goes along. `arc`: the line drawn for a flight. */
export function recordedPaths(recorded, legs, flights, view, page, arc) {
  const paths = new Map()
  if (!recorded?.length) return paths
  for (const [key, part] of partsOf(recorded, legs, flights)) {
    if (part.flight != null) { paths.set(key, arc(recorded[part.flight])); continue }
    const path = []
    for (let run = part.from[0]; run <= part.to[0]; run++) {
      const s = recorded[run]
      if (s.m !== 'g') continue
      const first = run === part.from[0] ? part.from[1] : 0, last = run === part.to[0] ? part.to[1] : s.p.length - 1
      let previous = view.x
      s.p.forEach(([lat, lng], i) => { // as the line itself is drawn: each run on the copy of the world closest to the page
        const m = project(lat, lng)
        m.x = previous = near(m.x, previous)
        if (i >= first && i <= last) path.push({ ...toPage(m, view, page), ...(i === first && path.length && { jump: true }) })
      })
    }
    if (path.length > 1 && lengthOf(path) > 0) paths.set(key, path)
  }
  return paths
}

// ---- place of the labels ---------------------------------------------------------------------

const over = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
const boxAt = (q, l) => ({ x: q.x - l.w / 2, y: q.y - l.h / 2, w: l.w, h: l.h })
export const middleBox = (l) => boxAt(pointAt(l.path, l.at ?? .5), l)
/**
 * Places the labels: where the user put them, or else in the middle of the line, slid along it or set beside it when the
 * middle would hide something. `avoid`: [rectangles, what covering one of them costs]. A label off the map is left out.
 */
export function placeLabels(list, { avoid, shown, free, line }) {
  const placed = [], inside = (b) => b.x > free.x + 2 && b.x + b.w < free.x + free.w - 2 && b.y > free.y + 2 && b.y + b.h < free.y + free.h - 2
  const put = (l, q, at) => placed.push({ ...l, ...boxAt(q, l), cx: q.x, cy: q.y, at })
  for (const l of list.filter((x) => x.at != null)) { const q = pointAt(l.path, l.at); if (shown(q)) put(l, q, l.at) }
  for (const l of list.filter((x) => x.at == null)) {
    let best = null
    const tryOne = (at, side) => {
      const on = pointAt(l.path, at), off = side * (Math.abs(on.dy) * l.w / 2 + Math.abs(on.dx) * l.h / 2 + (l.width ?? line) / 2 + 4), q = { x: on.x - on.dy * off, y: on.y + on.dx * off }, b = boxAt(q, l)
      let cost = Math.abs(at - .5) * 40 + (side ? 14 : 0)
      if ((best && cost >= best.cost) || !shown(q)) return
      if (!inside(b)) cost += 90
      for (const [boxes, price] of avoid) cost += boxes.filter((o) => over(o, b)).length * price
      cost += placed.filter((o) => over(o, b)).length * 150
      if (!best || cost < best.cost) best = { q, at, cost }
    }
    for (let d = 0; d < .42; d += .04) for (const at of d ? [.5 - d, .5 + d] : [.5]) for (const side of [0, 1, -1]) tryOne(at, side)
    if (best) put(l, best.q, best.at)
  }
  return placed
}
