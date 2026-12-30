// Shapes the map can be cut into. Each outline is a list of points in a box one unit wide, so that the same points
// draw it, tell whether a place is inside, and make the previews. `w / h` is `ratio`; without one the shape fills
// the room it has. `core`: the part of the box, as x0, y0, x1, y1, where the trip is framed.
const TAU = 2 * Math.PI
const ring = (n, f) => Array.from({ length: n }, (_, i) => f(i / n * TAU))
const arc = (x, y, r, from, to, n = 60) => Array.from({ length: n + 1 }, (_, i) => { const a = (from + (to - from) * i / n) * TAU / 360; return [x + r * Math.cos(a), y + r * Math.sin(a)] })
const polar = (n, turn, r) => ring(n, (a) => [r * Math.cos(a + turn), r * Math.sin(a + turn)])

const PIN = Math.acos(.5 / .85) * 360 / TAU // where the sides of the pin leave its round head
export const SHAPES = {
  rounded: { core: [.05, .05, .95, .95], corners: .09 },
  circle: { core: [.16, .16, .84, .84], points: ring(240, (a) => [Math.cos(a), Math.sin(a)]) },
  oval: { core: [.16, .16, .84, .84], ratio: .76, points: ring(240, (a) => [.76 * Math.cos(a), Math.sin(a)]) },
  heart: { core: [.18, .2, .82, .62], points: ring(300, (t) => [16 * Math.sin(t) ** 3, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))]) },
  star: { core: [.3, .36, .7, .72], points: ring(10, (a) => { const r = Math.round(a / TAU * 10) % 2 ? .5 : 1; return [r * Math.sin(a), -r * Math.cos(a)] }) },
  hexagon: { core: [.1, .24, .9, .76], points: polar(6, TAU / 4, 1) },
  arch: { core: [.08, .26, .92, .95], points: [...arc(.5, .5, .5, 180, 360, 120), [1, 1.36], [0, 1.36]] },
  pin: { core: [.18, .13, .82, .6], points: [...arc(.5, .5, .5, 90 + PIN, 450 - PIN, 200), [.5, 1.35]] },
  house: { core: [.08, .42, .92, .95], points: [[.5, 0], [1, .42], [1, 1.12], [0, 1.12], [0, .42]] },
}

/** Points brought into a box from 0 to 1 each way, with the box's proportions. */
for (const s of Object.values(SHAPES)) if (s.points) {
  const xs = s.points.map((p) => p[0]), ys = s.points.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0
  s.ratio = w / h
  s.points = s.points.map(([x, y]) => [(x - x0) / w, (y - y0) / h])
}

/** The outline inside `room`, as large as it goes and in its middle: its box, its points, and the box to frame the trip in. */
export function outline(kind, room) {
  const { ratio = room.w / room.h, points, corners, core } = SHAPES[kind], w = Math.min(room.w, room.h * ratio), h = w / ratio
  const box = { x: room.x + (room.w - w) / 2, y: room.y + (room.h - h) / 2, w, h }, r = corners * Math.min(w, h)
  const list = points?.map(([x, y]) => ({ x: box.x + x * w, y: box.y + y * h }))
    ?? [[w - r, r, -90], [w - r, h - r, 0], [r, h - r, 90], [r, r, 180]].flatMap(([x, y, a]) => arc(box.x + x, box.y + y, r, a, a + 90, 24)).map(([x, y]) => ({ x, y }))
  return { box, points: list, core: { x: box.x + core[0] * w, y: box.y + core[1] * h, w: (core[2] - core[0]) * w, h: (core[3] - core[1]) * h } }
}

export function insideOf(points, q) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j]
    if (a.y > q.y !== b.y > q.y && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
