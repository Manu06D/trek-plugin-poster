// Draws a poster on a canvas whose unit is the poster unit. The same calls make the preview and the
// print file; only the scale of the canvas differs.
import { simplify } from '../server/lib/track.js'
import { near, project, tilesFor, toPage, unproject, unwrap, zoomOf } from './geo.js'
import { coordinates, language } from './i18n.js'
import { TRANSPORTS } from './icons.js'
import { labelOf, legList, middleBox, placeLabels, recordedPaths } from './legs.js'
import { boundsOf, boxOf, frameOf, pageOf, pictureSize, sourceRect } from './print.js'
import { ATTRIBUTION, STYLES, fontOf } from './styles.js'
import { insideOf, outline } from './shapes.js'
import { apart, contrastOf, mix } from './themes.js'

export const styleOf = (doc) => STYLES[doc.style] ?? STYLES.light

/** Page without its border, and the part of it the text band leaves to the map. */
export function areas(doc, page) {
  const b = doc.border
  const inner = { x: b, y: b, w: page.W - 2 * b, h: page.H - 2 * b }
  const h = doc.band.pos === 'none' ? 0 : doc.band.h
  const band = h ? { ...inner, y: doc.band.pos === 'top' ? b : page.H - b - h, h } : null
  const free = { ...inner, y: inner.y + (doc.band.pos === 'top' ? h : 0), h: inner.h - h }
  return { inner, band, free }
}

// ---- shape of the map ------------------------------------------------------------------------

/** Room for a shape: what the texts leave, with a margin of its own when the page has no border. */
function roomFor(doc, page) {
  const { free } = areas(doc, page), pad = Math.max(24, 50 - doc.border) // the credit line fits beside it
  return { x: free.x + pad, y: free.y + pad, w: free.w - 2 * pad, h: free.h - 2 * pad }
}
export const isWorld = (doc) => doc.shape?.kind === 'world'
/** The outline the map is cut to, or null: a whole page of map, or the world, whose coasts are its shape. */
export const shapeOf = (doc, page) => (doc.shape && !isWorld(doc) ? outline(doc.shape.kind, roomFor(doc, page)) : null)
/** What is around a shape has the colour of the text area. */
const paperOf = (doc) => doc.band.color
/** Whether the shape is outlined: as the user said, or when its ground would melt into the paper. */
export const hasLine = (doc) => doc.shape?.line ?? apart(styleOf(doc).land, paperOf(doc)) < .05
const trace = (ctx, points) => { points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath() }

// One world, cut in the Bering Strait, without the poles that this projection blows up.
const WORLD = { x0: .03, x1: 1.03, y0: project(83.7, 0).y, y1: project(-57, 0).y }
export function worldView(doc, page) {
  const r = roomFor(doc, page), s = Math.max((WORLD.x1 - WORLD.x0) / r.w, (WORLD.y1 - WORLD.y0) / r.h)
  return { x: (WORLD.x0 + WORLD.x1) / 2 - (r.x + r.w / 2 - page.W / 2) * s, y: (WORLD.y0 + WORLD.y1) / 2 - (r.y + r.h / 2 - page.H / 2) * s, s }
}
/** The colour of the lands on a world map: the one of the style that shows best on the paper. */
export function worldColor(doc) {
  const st = styleOf(doc), paper = paperOf(doc), best = [st.water, st.park, st.land].filter(Boolean).reduce((a, c) => (apart(c, paper) > apart(a, paper) + .02 ? c : a))
  return contrastOf(best, paper) > 1.3 ? best : mix(paper, st.ink, .3)
}
/** Whether a point of the page is on the map: off the texts, and inside the shape if there is one. */
export function onMap(doc, page) {
  const { free } = areas(doc, page), shape = shapeOf(doc, page)
  return (q) => within(q, free) && (!shape || insideOf(shape.points, q))
}

// ---- map -------------------------------------------------------------------------------------

const lerp = (z, z0, a, z1, b) => a + (b - a) * Math.max(0, Math.min(1, (z - z0) / (z1 - z0)))
const ROADS = [ // kind, from zoom, width at that zoom, width at zoom 15
  ['road6', 12.2, .5, 5], ['road5', 10.8, .5, 6], ['road4', 9.3, .5, 7], ['road3', 7.6, .5, 8], ['road2', 5.8, .5, 9], ['road1', 4.6, .5, 10],
]

// On a theme the roads are the drawing. Each class appears little by little over a zoom range, so that a
// wide view stays light. Kind, zoom where it starts, zoom where it has its full colour, width then, width at zoom 15.
const FINE_ROADS = [
  ['road7', 13, 14.6, .4, .8], ['road6', 11.4, 13, .4, 1.4], ['road5', 9.4, 11, .45, 1.9], ['road4', 7.4, 9.2, .48, 2.1], ['road3', 5.6, 7.2, .55, 2.6], ['road2', 4, 5.8, .65, 3], ['road1', 3, 4.6, .8, 3.5],
]
/** Width in units of a fine line: a larger sheet gets finer lines, and none is under a tenth of a millimetre. */
export const fineWidth = (w, page) => Math.max(.11 / page.mm, w * Math.sqrt(.297 / page.mm))

export function drawMap(ctx, doc, page, view, source) {
  const st = styleOf(doc), { inner } = areas(doc, page), z = zoomOf(view)
  ctx.save()
  ctx.beginPath(); ctx.rect(inner.x, inner.y, inner.w, inner.h); ctx.clip()
  ctx.fillStyle = st.land
  ctx.fillRect(inner.x, inner.y, inner.w, inner.h)
  // Beyond the map's last parallels: sea in the north, Antarctica in the south.
  const north = toPage({ x: 0, y: 0 }, view, page).y, south = toPage({ x: 0, y: 1 }, view, page).y
  if (north > inner.y) { ctx.fillStyle = st.water; ctx.fillRect(inner.x, inner.y, inner.w, north - inner.y + .5) }
  if (south < inner.y + inner.h) { ctx.fillStyle = st.ice ?? st.land; ctx.fillRect(inner.x, south - .5, inner.w, inner.y + inner.h - south + .5) }
  const tiles = tilesFor(view, page).map((t) => {
    const n = 2 ** t.z, at = toPage({ x: t.wx / n, y: t.y / n }, view, page)
    return { tile: source.ready(t), x: at.x, y: at.y, f: 1 / (n * view.s) }
  }).filter((t) => t.tile)
  const trace = (kind, close) => {
    for (const { tile, x, y, f } of tiles) {
      const list = tile.shapes[kind]
      if (!list) continue
      ctx.beginPath()
      for (const p of list) {
        ctx.moveTo(x + p[0] * f, y + p[1] * f)
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(x + p[i] * f, y + p[i + 1] * f)
        if (close) ctx.closePath()
      }
      if (close) ctx.fill(); else ctx.stroke()
    }
  }
  if (isWorld(doc)) {
    const a = toPage({ x: WORLD.x0, y: WORLD.y0 }, view, page), b = toPage({ x: WORLD.x1, y: WORLD.y1 }, view, page)
    ctx.fillStyle = paperOf(doc); ctx.fillRect(inner.x, inner.y, inner.w, inner.h)
    ctx.save(); ctx.beginPath(); ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.clip()
    ctx.fillStyle = worldColor(doc); ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y)
    ctx.fillStyle = paperOf(doc); trace('water', true)
    ctx.strokeStyle = paperOf(doc); ctx.lineJoin = 'round'; ctx.lineWidth = .8; trace('border', false)
    ctx.restore()
    ctx.strokeStyle = paperOf(doc); ctx.lineWidth = 4; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y) // no hairline of land along the cut
    ctx.restore()
    return
  }
  const fill = (kind, color) => { if (color) { ctx.fillStyle = color; trace(kind, true) } }
  const line = (kind, color, width, dash = []) => { if (color) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash); trace(kind, false) } }
  ctx.lineJoin = ctx.lineCap = 'round'
  if (z > 5) fill('park', st.park)
  fill('green', st.green)
  fill('wood', st.wood); fill('sand', st.sand); fill('ice', st.ice)
  if (z > 8) fill('urban', st.urban)
  if (z > 5) line('river', st.river, st.poster ? fineWidth(lerp(z, 5, .9, 14, 3), page) : lerp(z, 5, .5, 14, 3))
  fill('water', st.water)
  if (z > 13.2) fill('building', st.building)
  if (doc.roads && st.classes) {
    for (const [kind, from, full, a, b] of FINE_ROADS) if (z > from) {
      const color = mix(st.land, st.classes[kind], Math.min(1, .25 + .75 * (z - from) / (full - from))), width = fineWidth(lerp(z, full, a, 15, b), page)
      line(`${kind}t`, color, width); line(kind, color, width)
    }
  } else if (doc.roads) {
    if (z > 10) line('rail', st.rail, lerp(z, 10, .5, 15, 2))
    const shown = ROADS.filter(([, from]) => z > from)
    for (const [kind, from, a, b] of shown) if (st.roadEdge) line(kind, st.roadEdge, lerp(z, from, a, 15, b) + 1.2)
    for (const [kind, from, a, b] of shown) line(kind, st.road, lerp(z, from, a, 15, b))
  }
  if (z > 4) line('region', st.region, .7, [4, 3])
  line('border', st.border, 1.3)
  line('disputed', st.border, 1.1, [4, 3])
  ctx.restore()
}

function nameIn(p, lang) {
  const name = p[`name:${lang}`] || p['name:en'] || p['name:latin'] || p.name
  return [`${p['name:latin']} City`, `${p['name:latin']} city`, `Ville de ${p['name:latin']}`].includes(name) ? p['name:latin'] : name // "Málaga City", "Ville de Burgos"
}
/** The town or village of the map closest to a point of the page, if one is close. */
export function nameAt(q, page, view, source, lang) {
  const far = { city: 0, town: 5, village: 9, suburb: 9 }
  let best = { cost: 32, name: '' }
  for (const t of tilesFor(view, page)) for (const { x, y, kind, p } of source.ready(t)?.names ?? []) {
    if (!(kind in far)) continue
    const n = 2 ** t.z, at = toPage({ x: (t.wx + x) / n, y: (t.y + y) / n }, view, page), cost = Math.hypot(at.x - q.x, at.y - q.y) + far[kind]
    if (cost < best.cost) best = { cost, name: nameIn(p, lang) }
  }
  return best.name
}

/** Names the map could show, most important first. */
function mapNames(doc, page, view, source, lang) {
  const st = styleOf(doc)
  if (!doc.labels || !st.text) return []
  const z = zoomOf(view), out = [], seen = new Set()
  for (const t of tilesFor(view, page)) {
    const tile = source.ready(t), n = 2 ** t.z
    for (const { x, y, kind, rank, p } of tile?.names ?? []) {
      const rule = {
        ocean: z < 7 && [0, 20], sea: z < 9 && [3, 17], country: z < 6.5 && [1, 19], city: rank < 2 + z * 1.6 && [4 + rank / 10, rank < 5 ? 18 : 16],
        town: z > 7 && [6 + rank / 20, 14], village: z > 9.6 && [8 + rank / 20, 12], suburb: z > 11.8 && [9 + rank / 20, 12],
      }[kind]
      if (!rule) continue
      const name = nameIn(p, lang)
      if (!name || seen.has(name)) continue
      seen.add(name)
      const water = kind === 'ocean' || kind === 'sea'
      out.push({ name, order: rule[0], size: rule[1], water, country: kind === 'country', ...toPage({ x: (t.wx + x) / n, y: (t.y + y) / n }, view, page) })
    }
  }
  return out.sort((a, b) => a.order - b.order)
}

// ---- route, steps ----------------------------------------------------------------------------

/** Steps that are shown, numbered and placed on the page. */
export function shownSteps(doc, trip, page, view) {
  const list = trip.steps.filter((s) => !(doc.steps[s.key]?.hidden ?? !s.planned))
  return unwrap(list, null).map((m, i) => {
    const s = list[i], own = doc.steps[s.key], hops = trip.steps.slice(trip.steps.indexOf(s), list[i + 1] ? trip.steps.indexOf(list[i + 1]) : undefined)
    return { ...s, by: hops.every((x) => x.by === s.by) ? s.by : null, n: i + 1, m, name: own?.name ?? s.name, caption: own?.caption ?? '', ...toPage(m, view, page) }
  })
}
const markerRadius = (doc) => ({ number: 10.5, dot: styleOf(doc).poster ? 4.6 : 6 })[doc.route.marker] ?? 0
const within = (q, r) => q.x > r.x && q.x < r.x + r.w && q.y > r.y && q.y < r.y + r.h
/** Where a photo was taken, if the poster shows it, the photo knows it and the map covers it. */
export function photoSpot(doc, p, page, view, anywhere = false) {
  if (!doc.gps || p.gps === false || p.lat == null || p.lng == null) return null
  const m = project(p.lat, p.lng)
  m.x = near(m.x, view.x)
  const q = toPage(m, view, page)
  return anywhere || onMap(doc, page)(q) ? { ...q, spot: true } : null
}
/**
 * The point each photo is tied to: where it was taken, or else its step. A spot under a marker is that marker. A photo
 * that left the map along with its spot stays tied to it, except when `placing`: it then goes to its step.
 */
export function anchors(doc, page, view, steps, placing = false) {
  const byKey = new Map(steps.map((s) => [s.key, s])), r = markerRadius(doc) + 4
  return (p) => {
    let q = photoSpot(doc, p, page, view)
    // Without a step to go back to, a poster without a trip just shows the photo, instead of a line leaving the map.
    if (!q && !placing && !(doc.free && !steps.length)) {
      const far = photoSpot(doc, p, page, view, true), s = byKey.get(p.step), away = (o) => (o ? Math.hypot(o.x - p.x, o.y - p.y) : Infinity)
      if (far && away(far) < away(s)) q = far
    }
    return q ? steps.find((s) => Math.hypot(s.x - q.x, s.y - q.y) < r) ?? q : byKey.get(p.step)
  }
}
function bend(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y
  return { x: (a.x + b.x) / 2 + dy * .18, y: (a.y + b.y) / 2 - dx * .18 }
}
const dashOf = (kind, w) => ({ dashed: [w * 3.2, w * 2.4], dotted: [.01, w * 2.2] })[kind] ?? []

function routeLines(doc, page, view, steps, recorded) {
  const lines = []
  if (doc.route.source === 'recorded') {
    for (const s of recorded ?? []) {
      let previous = view.x
      const pts = s.p.map(([lat, lng]) => {
        const m = project(lat, lng)
        m.x = previous = near(m.x, previous)
        const q = toPage(m, view, page)
        return [q.x, q.y]
      })
      if (s.m === 'f') { if (doc.route.flights) { const [a, b] = pts.map(([x, y]) => ({ x, y })); lines.push({ a, b, c: bend(a, b), dash: [6, 7], thin: true }) } }
      else lines.push({ points: simplify(pts, .5) }) // half a unit is 0.1 mm on A4, 0.25 mm on 50x70
    }
    return lines
  }
  for (const l of legList(doc, steps)) if (l.line !== 'hidden') lines.push({ key: l.key, a: l.a, b: l.b, c: l.line === 'curve' ? bend(l.a, l.b) : null, color: l.color, width: l.width, kind: l.dash })
  return lines
}

/** Points along the route, so that automatic placement can keep off it. */
export function routePoints(doc, page, view, steps, recorded) {
  return routeLines(doc, page, view, steps, recorded).flatMap((l) => {
    if (l.points) return l.points.map(([x, y]) => ({ x, y }))
    const c = l.c ?? { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 }
    return Array.from({ length: 12 }, (_, i) => { const t = i / 11, u = 1 - t; return { x: u * u * l.a.x + 2 * u * t * c.x + t * t * l.b.x, y: u * u * l.a.y + 2 * u * t * c.y + t * t * l.b.y } })
  })
}

/** The legs, in order. `path` is the line drawn for it, or null: a hidden line, or a place the recording does not go to. `travel`: see `tripSteps`. */
export function legsOf(doc, page, view, steps, recorded, travel) {
  const legs = legList(doc, steps, travel)
  const curve = ({ a, b, c }) => (c ? Array.from({ length: 33 }, (_, i) => { const t = i / 32, u = 1 - t; return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y } }) : [a, b].map(({ x, y }) => ({ x, y })))
  const paths = doc.route.source === 'recorded'
    ? recordedPaths(recorded, legs, doc.route.flights, view, page, (run) => curve(routeLines({ route: { source: 'recorded', flights: true } }, page, view, [], [run])[0]))
    : new Map(routeLines(doc, page, view, steps).map((l) => [l.key, curve(l)]))
  return legs.map((l) => ({ ...l, path: paths.get(l.key) ?? null }))
}

/** What the labels say and how large they are, before they get a place. */
function measureLabels(ctx, doc, page, view, steps, recorded, travel) {
  const labels = doc.route.legs
  if (labels.show === 'none' && ![labels.own, doc.route.each ?? {}].flatMap(Object.values).some((o) => o.show && o.show !== 'none')) return []
  const size = labels.size
  ctx.font = fontOf(doc.route.font, size, true)
  return legsOf(doc, page, view, steps, recorded, travel).filter((l) => l.path).map((l) => {
    const { icon, words, at } = labelOf(labels, l), text = words && ctx.measureText(words).width
    return { key: l.key, path: l.path, ...(doc.route.source === 'recorded' ? { color: doc.route.color, width: doc.route.width } : { color: l.color, width: l.width }), icon, words, at, size, h: size * 1.9, w: words ? text + size * 1.3 + (icon ? size * 1.5 : 0) : size * 1.9 }
  }).filter((l) => l.icon || l.words)
}
const glyphs = {}
/** A label: a tab of the map's own colour edged like its line, so that it reads on any map, its words in the colour and font of the step names. */
function drawLabel(ctx, doc, l) {
  const st = styleOf(doc), ink = st.small ?? st.ink, { size } = l, icon = size * 1.3
  ctx.save()
  ctx.beginPath(); ctx.roundRect(l.x, l.y, l.w, l.h, l.h / 2)
  ctx.fillStyle = st.halo; ctx.fill()
  ctx.strokeStyle = l.color; ctx.lineWidth = Math.max(1.2, size * .11); ctx.stroke()
  if (l.icon) {
    ctx.save()
    const x = l.words ? l.x + size * .6 : l.x + (l.w - icon) / 2
    ctx.translate(x, l.y + (l.h - icon) / 2); ctx.scale(icon / 24, icon / 24)
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.lineCap = ctx.lineJoin = 'round'
    ctx.stroke(glyphs[l.icon] ??= new Path2D(TRANSPORTS[l.icon] ?? TRANSPORTS.other))
    ctx.restore()
  }
  if (l.words) {
    ctx.font = fontOf(doc.route.font, size, true); ctx.fillStyle = ink; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'
    ctx.fillText(l.words, l.x + l.w - size * .65, l.y + l.h / 2 + size * .35)
  }
  ctx.restore()
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

function labelBox(ctx, text, caption, font, size) {
  ctx.font = fontOf(font, size, true)
  let w = ctx.measureText(text).width
  if (caption) { ctx.font = fontOf(font, size * .82); w = Math.max(w, ctx.measureText(caption).width) }
  return { w, h: size * 1.15 + (caption ? size : 0) }
}

/** The map melting into the paper under the texts, and a little at the opposite edge. */
function drawFade(ctx, doc, { inner, band }) {
  const top = doc.band.pos === 'top', fade = (y0, y1, stops) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1), hex = (a) => Math.round(a * 255).toString(16).padStart(2, '0')
    for (const [at, a] of stops) g.addColorStop(at, doc.band.color + hex(a))
    ctx.fillStyle = g
    ctx.fillRect(inner.x, Math.min(y0, y1), inner.w, Math.abs(y1 - y0))
  }
  const from = top ? band.y + band.h + 110 : band.y - 110, to = top ? inner.y : inner.y + inner.h
  fade(from, to, [[0, 0], [.3, .28], [.5, .62], [.7, .84], [1, .95]])
  const far = top ? inner.y + inner.h : inner.y
  fade(far, far + (top ? -130 : 130), [[0, .72], [.5, .3], [1, 0]])
}

/** Everything on the map under the photos: place names, route, markers, labels of the legs, step names, text band, border. Returns where the labels are. */
export function drawUnder(ctx, scene) {
  const { doc, page, view, source, trip, recorded, lang, photoBoxes = [] } = scene
  const st = styleOf(doc), { inner, band, free } = areas(doc, page)
  const steps = shownSteps(doc, trip, page, view)
  const r = markerRadius(doc) || 6
  // Lines a step name should keep off: the route and the links to the photos.
  const line = routePoints(doc, page, view, steps, recorded)
  const anchorOf = anchors(doc, page, view, steps), dots = []
  for (const p of doc.photos) {
    const s = p.link && !p.hidden && anchorOf(p)
    if (s?.spot) dots.push({ x: s.x - 6, y: s.y - 6, w: 12, h: 12 })
    if (s) for (let t = 0; t <= 1; t += .02) line.push({ x: s.x + (p.x - s.x) * t, y: s.y + (p.y - s.y) * t })
  }
  ctx.save()
  ctx.beginPath(); ctx.rect(inner.x, inner.y, inner.w, inner.h); ctx.clip()

  const shape = shapeOf(doc, page), shown = onMap(doc, page)
  if (shape) { // paper all around: the map itself, underneath, can go on moving
    ctx.fillStyle = paperOf(doc)
    ctx.beginPath(); ctx.rect(inner.x - 1, inner.y - 1, inner.w + 2, inner.h + 2); trace(ctx, shape.points); ctx.fill('evenodd')
  } else if (band && doc.band.fade && !doc.shape) drawFade(ctx, doc, { inner, band })

  // Step names first find their place, then the map's own names fill what is left.
  const visible = steps.filter(shown)
  const taken = [...dots, ...visible.map((s) => ({ x: s.x - r, y: s.y - r, w: 2 * r, h: 2 * r }))]
  const labels = [], onLines = measureLabels(ctx, doc, page, view, steps, recorded, trip.travel), middles = onLines.map(middleBox)
  if (doc.route.names) for (const s of visible) {
    const text = s.name.length > 34 ? s.name.slice(0, 33).trimEnd() + '…' : s.name
    if (!text) continue
    const size = doc.route.nameSize, b = labelBox(ctx, text, s.caption, doc.route.font, size), g = r + 5
    const spots = [[s.x + g, s.y - b.h / 2, 'left'], [s.x - g - b.w, s.y - b.h / 2, 'right'], [s.x - b.w / 2, s.y - g - b.h, 'center'], [s.x - b.w / 2, s.y + g, 'center'],
      [s.x + g * .7, s.y - g * .7 - b.h, 'left'], [s.x + g * .7, s.y + g * .7, 'left'], [s.x - g * .7 - b.w, s.y - g * .7 - b.h, 'right'], [s.x - g * .7 - b.w, s.y + g * .7, 'right']]
      .map(([x, y, align]) => ({ x, y, w: b.w, h: b.h, align }))
      .filter((q) => q.x > free.x + 4 && q.x + q.w < free.x + free.w - 4 && q.y > free.y + 4 && q.y + q.h < free.y + free.h - 4)
    const cost = (q) => photoBoxes.filter((p) => overlap(p, q)).length * 100 + middles.filter((p) => overlap(p, q)).length * 40 + line.filter((p) => overlap({ ...p, w: 0, h: 0 }, q)).length
    const spot = spots.filter((q) => !taken.some((t) => overlap(t, q))).sort((a, b) => cost(a) - cost(b))[0]
    if (!spot) continue
    taken.push(spot)
    labels.push({ ...spot, text, caption: s.caption, size })
  }

  // The labels of the legs keep off the markers, the step names and the photos, unless the user put them there.
  const tabs = placeLabels(onLines, { avoid: [[taken, 100], [photoBoxes, 60]], shown, free, line: doc.route.width })
  taken.push(...tabs)

  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  for (const n of mapNames(doc, page, view, source, lang)) {
    ctx.font = n.water ? `italic ${fontOf('lora', n.size)}` : fontOf('outfit', n.size, n.country)
    const text = n.country ? n.name.toUpperCase() : n.name, w = ctx.measureText(text).width
    const box = { x: n.x - w / 2 - 6, y: n.y - n.size - 4, w: w + 12, h: n.size * 1.5 + 6 }
    if (box.x < free.x || box.y < free.y || box.x + box.w > free.x + free.w || box.y + box.h > free.y + free.h || taken.some((t) => overlap(t, box))) continue
    if (shape && ![[0, 0], [1, 0], [0, 1], [1, 1]].every(([i, j]) => shown({ x: box.x + i * box.w, y: box.y + j * box.h }))) continue
    // No half-hidden names under a photo, and none struck through by the route.
    if (photoBoxes.some((p) => overlap(p, box)) || (!n.country && line.some((p) => overlap({ ...p, w: 0, h: 0 }, box)))) continue
    if (steps.some((s) => s.name === n.name && Math.hypot(s.x - n.x, s.y - n.y) < 60)) continue
    taken.push(box)
    ctx.textAlign = 'center'
    if (!n.water) { ctx.strokeStyle = st.halo; ctx.lineWidth = n.size * .22; ctx.setLineDash([]); ctx.strokeText(text, n.x, n.y + n.size * .3) }
    ctx.fillStyle = n.water ? st.sea ?? st.text : st.text
    ctx.fillText(text, n.x, n.y + n.size * .3)
  }

  ctx.save()
  if (shape) { ctx.beginPath(); trace(ctx, shape.points); ctx.clip() }
  ctx.lineCap = 'round'
  for (const l of routeLines(doc, page, view, steps, recorded)) {
    const width = l.width ?? doc.route.width
    ctx.strokeStyle = l.color ?? doc.route.color
    ctx.lineWidth = l.thin ? width * .6 : width
    ctx.setLineDash(l.dash ?? dashOf(l.kind ?? doc.route.dash, width))
    ctx.beginPath()
    if (l.points) l.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
    else { ctx.moveTo(l.a.x, l.a.y); if (l.c) ctx.quadraticCurveTo(l.c.x, l.c.y, l.b.x, l.b.y); else ctx.lineTo(l.b.x, l.b.y) }
    ctx.stroke()
  }
  ctx.restore()
  ctx.setLineDash([])
  if (shape && hasLine(doc)) { ctx.beginPath(); trace(ctx, shape.points); ctx.strokeStyle = doc.texts.title.color; ctx.lineWidth = 2.4; ctx.stroke() }

  if (doc.route.marker !== 'none') for (const s of doc.shape ? visible : steps) {
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 7)
    ctx.fillStyle = doc.route.markerColor; ctx.fill()
    ctx.lineWidth = 2.2; ctx.strokeStyle = st.halo; ctx.stroke()
    if (doc.route.marker === 'number') {
      ctx.fillStyle = contrast(doc.route.markerColor); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.font = fontOf('outfit', s.n > 99 ? 9 : 12, true)
      ctx.fillText(String(s.n), s.x, s.y + .6)
    }
  }
  for (const l of tabs) drawLabel(ctx, doc, l)
  ctx.textBaseline = 'alphabetic'
  for (const l of labels) {
    const x = l.align === 'left' ? l.x : l.align === 'right' ? l.x + l.w : l.x + l.w / 2
    ctx.textAlign = l.align
    ctx.strokeStyle = st.halo; ctx.fillStyle = st.small ?? st.ink
    const put = (text, size, bold, y) => { ctx.font = fontOf(doc.route.font, size, bold); ctx.lineWidth = size * .26; ctx.strokeText(text, x, y); ctx.fillText(text, x, y) }
    put(l.text, l.size, true, l.y + l.size * .92)
    if (l.caption) put(l.caption, l.size * .82, false, l.y + l.size * 1.92)
  }
  if (band && !doc.band.fade) { ctx.fillStyle = doc.band.color; ctx.fillRect(band.x, band.y, band.w, band.h) }
  ctx.restore()
  if (doc.border) {
    // Around a shape, margin and paper of one colour meet without a hairline of map.
    if (doc.shape && paperOf(doc) === doc.borderColor) { ctx.strokeStyle = doc.borderColor; ctx.lineWidth = 3; ctx.strokeRect(inner.x, inner.y, inner.w, inner.h) }
    ctx.fillStyle = doc.borderColor
    ctx.beginPath(); ctx.rect(0, 0, page.W, page.H); ctx.rect(inner.x, inner.y, inner.w, inner.h); ctx.fill('evenodd')
  }
  return tabs
}

export function contrast(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  return .299 * r + .587 * g + .114 * b > .6 ? '#111111' : '#ffffff'
}

// ---- photos ----------------------------------------------------------------------------------

/** Line from a photo to its point on the map (see `anchors`), drawn before the photo so that the photo covers its start. */
export function drawLink(ctx, doc, p, step) {
  if (!p.link || p.hidden || !step) return
  ctx.save()
  // Towards a point outside the map, the line stops at the map's edge instead of crossing the texts.
  const page = pageOf(doc.format, doc.orient), { free } = areas(doc, page)
  if (doc.shape && !onMap(doc, page)(step)) { ctx.restore(); return }
  if (!within(step, free)) { ctx.beginPath(); ctx.rect(free.x, free.y, free.w, free.h); ctx.clip() }
  ctx.strokeStyle = ctx.fillStyle = p.linkColor ?? doc.route.markerColor
  // The line stops at the marker, so that its number stays readable.
  const gap = step.spot ? 0 : markerRadius(doc), far = Math.hypot(p.x - step.x, p.y - step.y) || 1, f = Math.min(1, gap / far)
  ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(step.x + (p.x - step.x) * f, step.y + (p.y - step.y) * f)
  const color = ctx.strokeStyle
  ctx.strokeStyle = styleOf(doc).halo; ctx.lineWidth = 3.4; ctx.stroke() // seen on a sea of its own colour too
  ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke()
  if (!gap) {
    if (step.spot) { ctx.save(); ctx.fillStyle = styleOf(doc).halo; ctx.beginPath(); ctx.arc(step.x, step.y, 5.4, 0, 7); ctx.fill(); ctx.restore() }
    ctx.beginPath(); ctx.arc(step.x, step.y, 4, 0, 7); ctx.fill()
  }
  ctx.restore()
}

/** `image` may be smaller than the photo: the preview uses a reduced copy. */
export function drawPhoto(ctx, p, image) {
  if (p.hidden) return
  const box = boxOf(p), pic = pictureSize(p), f = frameOf(p), src = sourceRect(p)
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.rotate((p.rot || 0) * Math.PI / 180)
  const x = -box.w / 2 + f.l, y = -box.h / 2 + f.t
  const shape = (grow) => {
    ctx.beginPath()
    if (p.shape === 'circle') ctx.ellipse(x + pic.w / 2, y + pic.h / 2, pic.w / 2 + grow, pic.h / 2 + grow, 0, 0, 7)
    else if (p.shape === 'rounded') ctx.roundRect(x - grow, y - grow, pic.w + 2 * grow, pic.h + 2 * grow, p.size * .07 + grow)
    else ctx.rect(x - grow, y - grow, pic.w + 2 * grow, pic.h + 2 * grow)
  }
  if (p.shape === 'polaroid') {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-box.w / 2, -box.h / 2, box.w, box.h)
    ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = .6; ctx.strokeRect(-box.w / 2, -box.h / 2, box.w, box.h)
  } else if (p.outline.width) { shape(p.outline.width); ctx.fillStyle = p.outline.color; ctx.fill() }
  ctx.save()
  shape(0); ctx.clip()
  if (image) {
    const k = image.width / p.w
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, src.x * k, src.y * k, src.w * k, src.h * k, x, y, pic.w, pic.h)
  } else { ctx.fillStyle = '#9aa1ab'; ctx.fillRect(x, y, pic.w, pic.h) }
  ctx.restore()
  if (p.shape === 'polaroid' && p.caption) {
    ctx.fillStyle = '#26292e'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    let size = p.size * .1
    ctx.font = fontOf('caveat', size, true)
    size *= Math.min(1, pic.w / ctx.measureText(p.caption).width)
    ctx.font = fontOf('caveat', size, true)
    ctx.fillText(p.caption, 0, box.h / 2 - f.b * .5)
  }
  ctx.restore()
}

// ---- texts -----------------------------------------------------------------------------------

export const TEXTS = ['title', 'subtitle', 'dates', 'coords', 'description']
/** The words of a text; the coordinates are those of the middle of the page. */
/** The middle of the map one sees: under a fading band it goes on to the foot of the page, a plain band ends it. */
function middle(doc) {
  const page = pageOf(doc.format, doc.orient), shape = shapeOf(doc, page), { free } = areas(doc, page)
  if (shape) return { x: doc.view.x, y: doc.view.y + (shape.box.y + shape.box.h / 2 - page.H / 2) * doc.view.s }
  const { x, y, s } = isWorld(doc) ? doc.shape.view : doc.view // the middle of the whole world says nothing of the trip
  if (doc.band.fade || doc.band.pos === 'none') return { x, y }
  return { x, y: y + (free.y + free.h / 2 - page.H / 2) * s }
}
export const wordsOf = (doc, id) => (id === 'coords' ? coordinates(unproject(middle(doc))) : doc.texts[id].text)
const RULE = { gap: 20, w: 240 } // the thin line under the title
const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Devanagari}\p{Script=Bengali}]/u // letters that must not be pulled apart

function setText(ctx, t, text) {
  ctx.font = fontOf(t.font, t.size, t.bold)
  const space = t.spacing && !JOINED.test(text) ? t.spacing * t.size : 0
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${space}px`
  return space
}

function wrap(ctx, text, width) {
  return String(text).split('\n').flatMap((part) => {
    const lines = ['']
    for (const word of part.split(/\s+/)) {
      const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word
      if (lines.at(-1) && ctx.measureText(next).width > width) lines.push(word); else lines[lines.length - 1] = next
    }
    return lines
  })
}

/** Position and lines of each text. Those never moved by hand are stacked in the band. */
export function layoutTexts(ctx, doc, page) {
  const { band, inner } = areas(doc, page), pad = 42
  const home = band ?? { ...inner, y: inner.y + inner.h - 240, h: 240 }
  // On a theme the credit line stands under the texts, at the foot of the page.
  const gap = 6, credit = doc.band.fade && (doc.band.pos === 'top') === creditOnTop(doc) ? 34 : 0, room = home.h - credit
  const measure = (k) => {
    const boxes = []
    for (const id of TEXTS) {
      const own = doc.texts[id], words = own.caps ? wordsOf(doc, id).toLocaleUpperCase(language()) : wordsOf(doc, id)
      if (!own.on || !words.trim()) continue
      const t = k < 1 && own.x == null ? { ...own, size: own.size * k } : own, w = t.w ?? home.w - 2 * pad
      const space = setText(ctx, t, words), lines = wrap(ctx, words, w), step = t.size * 1.22, rule = id === 'title' && doc.rule
      boxes.push({ id, t, lines, step, space, rule, w, h: lines.length * step + (rule ? RULE.gap : 0), x: t.x ?? home.x + pad, y: t.y, auto: t.x == null })
    }
    const stack = boxes.filter((b) => b.auto)
    return { boxes, stack, tall: stack.reduce((n, b) => n + b.h + gap, -gap) }
  }
  ctx.save()
  let k = 1, { boxes, stack, tall } = measure(k)
  // Texts over a fading map may not run into the credit line: they shrink together instead.
  while (doc.band.fade && tall > room - 16 && k > .4) ({ boxes, stack, tall } = measure(k *= .94))
  ctx.restore()
  let y = home.y + (creditOnTop(doc) ? credit : 0) + Math.max(12, (room - tall) / 2)
  for (const b of stack) { b.y = y; y += b.h + gap }
  return boxes
}

export function drawOver(ctx, scene) {
  const { doc, page } = scene
  ctx.save()
  for (const b of layoutTexts(ctx, doc, page)) {
    const space = setText(ctx, b.t, b.lines.join(' '))
    ctx.fillStyle = b.t.color; ctx.textAlign = b.t.align; ctx.textBaseline = 'alphabetic'
    // The space after the last letter does not count when a line is centred or set right.
    const side = { left: 0, center: .5, right: 1 }[b.t.align], x = b.x + b.w * side + space * side
    b.lines.forEach((l, i) => ctx.fillText(l, x, b.y + i * b.step + b.t.size * .95))
    if (b.rule) { ctx.globalAlpha = .45; ctx.fillRect(b.x + (b.w - RULE.w) * side, b.y + b.h - RULE.gap / 2, RULE.w, 1.3); ctx.globalAlpha = 1 }
  }
  // Required by the map data's licences, in print too: last, so that no photo hides it.
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
  if (styleOf(doc).poster) { drawFineCredit(ctx, doc, page); ctx.restore(); return }
  const { free } = areas(doc, page), size = 10
  ctx.font = fontOf('outfit', size)
  const w = ctx.measureText(ATTRIBUTION).width + 10, h = size * 1.7
  const x = free.x + free.w - w, y = creditOnTop(doc) ? free.y : free.y + free.h - h
  ctx.globalAlpha = .82; ctx.fillStyle = doc.shape ? paperOf(doc) : styleOf(doc).land; ctx.fillRect(x, y, w, h)
  ctx.globalAlpha = 1; ctx.fillStyle = styleOf(doc).ink; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'
  ctx.fillText(ATTRIBUTION, x + 5, y + h / 2 + .5)
  ctx.restore()
}

const creditOnTop = (doc) => doc.credit === 'top'
/** The credit line of a theme: centred at the foot or the head, on the paper itself unless something is under it. */
function drawFineCredit(ctx, doc, page) {
  const st = styleOf(doc), { inner } = areas(doc, page), size = 10.5
  setText(ctx, { font: 'oswald', size, spacing: .08 }, ATTRIBUTION)
  const w = ctx.measureText(ATTRIBUTION).width + 12, box = { x: inner.x + (inner.w - w) / 2, y: creditOnTop(doc) ? inner.y + 12 : inner.y + inner.h - 30, w, h: 18 }
  const plain = doc.band.color === st.band && (doc.shape || (doc.band.fade && doc.band.pos === (creditOnTop(doc) ? 'top' : 'bottom'))) && !doc.photos.some((p) => !p.hidden && overlap(boundsOf(p), box))
  if (!plain) { ctx.globalAlpha = .88; ctx.fillStyle = st.land; ctx.fillRect(box.x, box.y, box.w, box.h); ctx.globalAlpha = 1 }
  ctx.fillStyle = st.quiet; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(ATTRIBUTION, box.x + w / 2 + size * .04, box.y + box.h / 2 + .5)
}
