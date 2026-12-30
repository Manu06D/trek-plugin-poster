// Web Mercator, with x and y from 0 to 1. x may leave that range: a route over the date line keeps
// going instead of crossing the whole map.
export const project = (lat, lng) => {
  const s = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180)
  return { x: lng / 360 + .5, y: .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
}
/** The other way: latitude, and longitude brought back between -180 and 180. */
export const unproject = ({ x, y }) => ({ lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI, lng: ((x % 1) + 1) % 1 * 360 - 180 })
export const near = (x, ref) => x - Math.round(x - ref)

/** Projects stops one after the other, each on the copy of the world closest to the one before. */
export function unwrap(points, ref) {
  let previous = ref
  return points.map((p) => {
    const m = project(p.lat, p.lng)
    if (previous != null) m.x = near(m.x, previous)
    previous = m.x
    return m
  })
}

const MIN_SCALE = 1 / (2 ** 18 * 512) // mercator per unit, closest zoom
const MAX_SCALE = 1 / 1000 // the world is as wide as the page's short side
export const clampScale = (s) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, s))
export const zoomOf = (view) => Math.log2(1 / (view.s * 512))

/** View showing all points inside `rect`, with room left around them for photos. */
export function fitView(points, page, rect, fill = .62) {
  if (!points.length) return { x: .5, y: .5 + (page.H / 2 - (rect.y + rect.h / 2)) / rect.h, s: Math.min(MAX_SCALE, 1 / rect.h) }
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const s = clampScale(Math.max((x1 - x0) / (rect.w * fill), (y1 - y0) / (rect.h * fill), 1 / (2 ** 11 * 512)))
  // The page centre and the centre of the free area differ when there is a text band.
  return clampView({
    x: (x0 + x1) / 2 + (page.W / 2 - (rect.x + rect.w / 2)) * s,
    y: (y0 + y1) / 2 + (page.H / 2 - (rect.y + rect.h / 2)) * s, s,
  }, page)
}
export function clampView(v, page) {
  const s = clampScale(v.s), half = page.H / 2 * s
  return { x: v.x, y: half >= .5 ? .5 : Math.max(half, Math.min(1 - half, v.y)), s }
}
export const toPage = (m, view, page) => ({ x: (m.x - view.x) / view.s + page.W / 2, y: (m.y - view.y) / view.s + page.H / 2 })

/** Map tiles covering the page: 180 to 360 units wide each, so up to about 70 of them. */
export function tilesFor(view, page) {
  const z = Math.max(0, Math.min(14, Math.floor(Math.log2(1 / (view.s * 180)))))
  const n = 2 ** z
  const x0 = Math.floor((view.x - page.W / 2 * view.s) * n), x1 = Math.floor((view.x + page.W / 2 * view.s) * n)
  const y0 = Math.max(0, Math.floor((view.y - page.H / 2 * view.s) * n)), y1 = Math.min(n - 1, Math.floor((view.y + page.H / 2 * view.s) * n))
  const out = []
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ z, x: ((x % n) + n) % n, y, wx: x, id: `${z}/${((x % n) + n) % n}/${y}` })
  const cx = view.x * n - .5, cy = view.y * n - .5
  return out.sort((a, b) => Math.hypot(a.wx - cx, a.y - cy) - Math.hypot(b.wx - cx, b.y - cy))
}

export function distance(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}
