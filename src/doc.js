// The poster itself: plain data, replaced and never changed in place, so undo is a list of versions.
import { clampView, distance, fitView, near, project, toPage, unwrap } from './geo.js'
import { SIZES, boundsOf, pageOf } from './print.js'
import { autoPlace } from './place.js'
import { anchors, areas, isWorld, routePoints, shapeOf, shownSteps, styleOf, worldView } from './draw.js'
import { LABELS } from './legs.js'
import { STYLES, familyOf } from './styles.js'

export const VERSION = 1
export const MAX_PHOTOS = 80
/** How a photo looks when it is added, unless the poster says otherwise. */
export const FRAME = { shape: 'rect', size: 'M', outline: { color: '#ffffff', width: 4 } }

export function newPoster(trip, { dates = '', format = 'a3' } = {}) {
  const orient = 'portrait', page = pageOf(format, orient)
  const title = trip.trip.title || ''
  const doc = {
    v: VERSION, format, orient, border: 0, borderColor: '#ffffff', style: 'light', labels: true, roads: true,
    view: null, band: { pos: 'bottom', h: 215, color: '', fade: false },
    route: { source: 'plan', line: 'curve', segments: {}, color: '', width: 4.5, dash: 'solid', marker: 'number', markerColor: '', names: true, nameSize: 15, font: 'outfit', flights: true, recorded: null, legs: LABELS, each: {} },
    gps: true, shape: null, credit: 'bottom', rule: false, steps: {}, photos: [], frame: plainFrame(trip.frame ?? FRAME),
    texts: {
      title: text(title, { size: Math.max(40, Math.min(84, Math.round(1500 / Math.max(1, title.length)))), bold: true }),
      subtitle: text('', { size: 28 }), dates: text(dates, { size: 24, auto: true }), coords: text('', { size: 17, on: false }), description: text('', { size: 20 }),
    },
  }
  const styled = withStyle(doc, 'light')
  styled.view = fitTrip(styled, trip, page)
  return thinSteps(styled, trip, page)
}
const text = (value, more) => ({ text: value, on: true, x: null, y: null, w: null, font: 'outfit', bold: false, color: '', align: 'left', caps: false, spacing: 0, ...more })

// ---- styles ----------------------------------------------------------------------------------
// The first seven styles are colours for the map. A theme is a whole look: map, fade, text layout, font and
// route. Going from one family to the other puts the present look aside and brings back the one left before.

const frameColor = (st) => st.frame ?? FRAME.outline.color
const textColor = (st, id) => ({ coords: st.quiet, description: st.small })[id] ?? st.ink
const THEME_FRAMES = new Set(Object.values(STYLES).map((s) => s.frame).filter(Boolean))
/** The user's usual frame without the colour it took from a theme. */
const plainFrame = (f) => (THEME_FRAMES.has(f.outline.color) ? { ...f, outline: { ...f.outline, color: FRAME.outline.color } } : f)
const mapValues = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)]))
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]))
const ROUTE_LOOK = ['color', 'markerColor', 'width', 'marker', 'line', 'font', 'nameSize'], TEXT_LOOK = ['font', 'bold', 'align', 'size', 'color', 'caps', 'spacing', 'x', 'y', 'w']

const lookOf = (doc) => ({
  labels: doc.labels, rule: doc.rule, band: { ...doc.band }, route: pick(doc.route, ROUTE_LOOK), coords: doc.texts.coords.on, texts: mapValues(doc.texts, (t) => pick(t, TEXT_LOOK)),
})
const wear = (doc, look) => ({
  ...doc, labels: look.labels, rule: look.rule, band: { ...look.band }, route: { ...doc.route, ...look.route },
  texts: mapValues(doc.texts, (t, id) => ({ ...t, ...look.texts[id], ...(id === 'coords' && { on: look.coords }) })),
})

/** The look all themes share, with the colours of one of them. */
function themeLook(doc, st) {
  const line = (id, size, spacing, more) => ({ font: 'oswald', bold: false, align: 'center', size, color: textColor(st, id), caps: true, spacing, x: null, y: null, w: null, ...more })
  const { route } = doc, letters = Math.max(1, ...doc.texts.title.text.split('\n').map((x) => x.length))
  return {
    labels: false, rule: true, coords: true, band: { pos: 'bottom', h: 262, color: st.band, fade: true },
    route: { color: st.route, markerColor: st.marker, width: 2.4, marker: route.marker === 'none' ? 'none' : 'dot', line: route.line === 'hidden' ? 'hidden' : 'straight', font: 'oswald', nameSize: 14 },
    texts: {
      title: line('title', Math.round(Math.max(38, Math.min(76, 905 / (letters * .78)))), .2, { bold: true }),
      subtitle: line('subtitle', 24, .14), dates: line('dates', 27, .17), coords: line('coords', 18, .15), description: line('description', 18, .03, { caps: false }),
    },
  }
}
const classicLook = (doc, st) => ({
  labels: true, rule: false, coords: false, band: { pos: 'bottom', h: 215, color: st.band, fade: false }, route: { color: st.route, markerColor: st.marker, width: 4.5, marker: 'number', line: 'curve', font: 'outfit', nameSize: 15 },
  texts: mapValues(doc.texts, (_, id) => ({ font: 'outfit', bold: id === 'title', align: 'left', size: { title: 64, subtitle: 28, dates: 24 }[id] ?? 18, color: st.ink, caps: false, spacing: 0, x: null, y: null, w: null })),
})

/** Colours of the style worn now give way to the new ones; colours chosen by hand stay. */
function recolour(doc, style) {
  const old = styleOf(doc), st = STYLES[style]
  const swap = (value, was, now) => (!value || value === was ? now : value)
  return {
    ...doc, style, band: { ...doc.band, color: swap(doc.band.color, old.band, st.band) },
    route: { ...doc.route, color: swap(doc.route.color, old.route, st.route), markerColor: swap(doc.route.markerColor, old.marker, st.marker) },
    texts: mapValues(doc.texts, (t, id) => ({ ...t, color: swap(t.color, textColor(old, id), textColor(st, id)) })),
    ...reframe(doc, frameColor(old), frameColor(st)),
  }
}
function reframe(doc, was, now) {
  if (was === now) return {}
  const turn = (p) => (p.outline.color === was ? { ...p, outline: { ...p.outline, color: now } } : p)
  return { frame: turn(doc.frame), photos: doc.photos.map(turn) }
}
/** Whether the poster holds colours that its style did not give it. */
export function hasOwnColours(doc) {
  const st = styleOf(doc)
  return doc.band.color !== st.band || doc.route.color !== st.route || doc.route.markerColor !== st.marker || Object.entries(doc.texts).some(([id, t]) => t.color !== textColor(st, id))
}

/** `dates`: the trip's dates as the plugin writes them; a text that still says so will follow the language. */
export function withStyle(doc, style, dates = []) {
  const old = styleOf(doc), st = STYLES[style]
  const from = familyOf(doc.style), to = familyOf(style)
  if (from === to) return recolour(doc, style)
  const paper = `${doc.format}/${doc.orient}`
  const back = doc.kept?.[to]
  let next = { ...doc, style, ...reframe(doc, frameColor(old), frameColor(st)) }
  const look = back ? { ...back } : { classic: classicLook, theme: themeLook }[to](doc, st)
  if (back && back.paper !== paper) look.texts = mapValues(look.texts, (t) => ({ ...t, x: null, y: null, w: null }))
  next = withRoom({ ...wear(next, look), band: doc.band }, { band: look.band }) // photos clear of the texts stay clear of them
  if (back) {
    next = { ...recolour({ ...next, style: back.style }, style) }
    if (back.paper === paper) next.photos = next.photos.map((p) => { const m = back.moved[p.id]; return m && p.x === m[2] && p.y === m[3] ? { ...p, x: m[0], y: m[1] } : p })
  }
  if (st.poster && dates.includes(next.texts.dates.text)) next.texts.dates = { ...next.texts.dates, auto: true }
  const moved = Object.fromEntries(next.photos.flatMap((p, i) => { const q = doc.photos[i]; return p.x === q.x && p.y === q.y ? [] : [[p.id, [q.x, q.y, p.x, p.y]]] }))
  next.kept = { ...doc.kept, [from]: { ...lookOf(doc), style: doc.style, paper, moved } }
  return next
}

/** Dates never edited by hand are written in the language of the interface. */
export function withDates(doc, dates) {
  const t = doc.texts.dates
  return t.auto && dates && t.text !== dates ? { ...doc, texts: { ...doc.texts, dates: { ...t, text: dates } } } : doc
}

export function fitTrip(doc, trip, page, recorded) {
  const steps = trip.steps.filter((s) => !(doc.steps[s.key]?.hidden ?? !s.planned))
  let points = unwrap(steps.length ? steps : trip.steps, null)
  if (doc.route.source === 'recorded' && recorded?.length) {
    const line = recorded.filter((s) => s.m === 'g').flatMap((s) => s.p).map(([lat, lng]) => ({ lat, lng }))
    points = [...points, ...unwrap(line, points[0]?.x ?? null)]
  }
  if (isWorld(doc)) return worldView(doc, page)
  const shape = shapeOf(doc, page)
  if (!points.length && doc.free && doc.view) { // only an area chosen by hand: it is what has to be framed
    if (!shape) return doc.view
    const v = doc.shape.view ?? doc.view, { free: r } = areas({ ...doc, shape: null }, page), at = (x, y) => ({ x: v.x + (x - page.W / 2) * v.s, y: v.y + (y - page.H / 2) * v.s }), k = .12
    return fitView([at(r.x + r.w * k, r.y + r.h * k), at(r.x + r.w * (1 - k), r.y + r.h * (1 - k))], page, shape.core, .9)
  }
  return shape ? fitView(points, page, shape.core, .9) : fitView(points, page, areas(doc, page).free)
}

/** Steps closer together than their markers start hidden; the list lets the user show them again. */
export function thinSteps(doc, trip, page) {
  const steps = {}, kept = []
  for (const s of shownSteps(doc, trip, page, doc.view)) {
    if (kept.some((k) => Math.hypot(k.x - s.x, k.y - s.y) < 22)) steps[s.key] = { hidden: true }
    else kept.push(s)
  }
  return { ...doc, steps: { ...doc.steps, ...steps } }
}

/** The step a photo belongs to: a linked place, its position, its date, then the step chosen in the editor. */
export function stepFor(photo, trip, chosen, isShown = () => true) {
  const steps = trip.steps
  const shown = steps.filter((s) => isShown(s))
  const pool = shown.length ? shown : steps
  const nearest = (to) => pool.reduce((a, s) => (!a || distance(s, to) < distance(a, to) ? s : a), null)
  const linked = steps.find((s) => photo.places?.includes(s.place))
  if (linked) return (isShown(linked) ? linked : nearest(linked)).key
  if (photo.lat != null && pool.length) return nearest(photo).key
  if (photo.taken) {
    const day = photo.taken.slice(0, 10), minutes = Number(photo.taken.slice(11, 13)) * 60 + Number(photo.taken.slice(14, 16)) || 0
    const same = pool.filter((s) => s.date && s.date <= day && day <= (s.until ?? s.date))
    if (same.length) return same[Math.min(same.length - 1, Math.floor(minutes / 1440 * same.length))].key
  }
  return pool.some((s) => s.key === chosen) ? chosen : pool[0]?.key ?? null
}

/** The default frame as a photo's own settings. */
export const framed = (f) => ({ shape: f.shape, size: SIZES[f.size], outline: { ...f.outline } })

/** Every photo takes the default frame. Position, rotation, caption, zoom and focal point stay. */
export const frameAll = (doc) => ({ ...doc, photos: doc.photos.map((p) => ({ ...p, ...framed(doc.frame), crop: { ...p.crop, ratio: null } })) })

/** How many visible photos lie on another one. */
export function overlapping(doc) {
  const boxes = doc.photos.filter((p) => !p.hidden).map(boundsOf)
  return boxes.filter((a) => boxes.some((b) => a !== b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h)).length
}

export const newPhoto = (id, src, more) => ({
  id, src, name: '', w: 1, h: 1, step: null, x: 0, y: 0, rot: 0, crop: { zoom: 1, fx: .5, fy: .5, ratio: null },
  ...framed(FRAME), link: true, hidden: false, caption: '', ...more,
})

/**
 * The map moved or zoomed, and the photos with it. Each one stays as far as it was from its place on the map: where it
 * was taken, its step, or else the point under its middle. Sizes do not change.
 */
export function withView(doc, trip, view) {
  const page = pageOf(doc.format, doc.orient), was = doc.view, byKey = new Map(trip.steps.map((s) => [s.key, s]))
  const photos = doc.photos.map((p) => {
    const to = doc.gps && p.gps !== false && p.lat != null && p.lng != null ? p : byKey.get(p.step)
    const m = to ? project(to.lat, to.lng) : { x: was.x + (p.x - page.W / 2) * was.s, y: was.y + (p.y - page.H / 2) * was.s }
    m.x = near(m.x, was.x)
    const a = toPage(m, was, page), b = toPage(m, view, page)
    return { ...p, x: p.x + b.x - a.x, y: p.y + b.y - a.y }
  })
  return { ...doc, view, photos }
}

/** Cuts the map to a shape and frames the trip in it. Without a shape, the framing left before comes back. */
export function withShape(doc, trip, kind, recorded) {
  if ((doc.shape?.kind ?? null) === kind) return doc
  const page = pageOf(doc.format, doc.orient), before = doc.shape?.view ?? doc.view
  const next = { ...doc, shape: kind && { ...doc.shape, kind, view: before } }
  return withView(next, trip, kind ? fitTrip(next, trip, page, recorded) : clampView(before, page))
}
/** The world keeps its place on the page, whatever changes around it. */
export function settled(doc, trip) {
  if (!isWorld(doc)) return doc
  const v = worldView(doc, pageOf(doc.format, doc.orient))
  return v.x === doc.view.x && v.y === doc.view.y && v.s === doc.view.s ? doc : withView(doc, trip, v)
}

/** Turns the use of the photos' own positions on or off. Turned on, the photos that have one go there. */
export function withGps(doc, trip, on, recorded) {
  const next = { ...doc, gps: on }
  const list = on ? next.photos.filter((p) => !p.hidden && p.lat != null && p.gps !== false) : []
  return list.length ? placePhotos(next, trip, list, recorded) : { doc: next, crowded: 0 }
}

/** Gives a first position to `photos`, around what is already on the poster. `coming`: how many more will follow. */
export function placePhotos(doc, trip, photos, recorded, coming = 0) {
  const page = pageOf(doc.format, doc.orient), { free } = areas(doc, page)
  const steps = shownSteps(doc, trip, page, doc.view), anchorOf = anchors(doc, page, doc.view, steps, true)
  const ids = new Set(photos.map((p) => p.id)), others = doc.photos.filter((p) => !ids.has(p.id) && !p.hidden)
  const area = { x: free.x + 14, y: free.y + (doc.credit === 'top' ? 30 : 14), w: free.w - 28, h: free.h - 44 } // the credit line stays clear
  const dots = [...others, ...photos].filter((p) => p.link).map(anchorOf).filter((s) => s?.spot)
  const blocked = [...others.map(boundsOf), ...dots.map((s) => ({ x: s.x - 5, y: s.y - 5, w: 10, h: 10 })), ...steps.map((s) => ({ x: s.x - 9, y: s.y - 9, w: 18, h: 18 }))]
  const items = photos.map((p) => {
    const box = boundsOf(p) // with its shape, its outline and its rotation
    const at = anchorOf(p) ?? { x: area.x + area.w / 2, y: area.y + area.h / 2 }
    return { id: p.id, w: box.w, h: box.h, ax: Math.max(area.x, Math.min(area.x + area.w, at.x)), ay: Math.max(area.y, Math.min(area.y + area.h, at.y)) }
  })
  const spots = new Map(autoPlace(items, { area, blocked, soft: routePoints(doc, page, doc.view, steps, recorded), coming }).map((s) => [s.id, s]))
  const placed = photos.map((p) => {
    const s = spots.get(p.id)
    return { ...p, x: s.x, y: s.y, size: p.size * s.scale, outline: { ...p.outline, width: p.outline.width * s.scale } }
  })
  const update = new Map(placed.map((p) => [p.id, p]))
  return {
    doc: { ...doc, photos: [...doc.photos.map((p) => update.get(p.id) ?? p), ...placed.filter((p) => !doc.photos.some((q) => q.id === p.id))] },
    crowded: [...spots.values()].filter((s) => s.crowded).length,
  }
}

/** A wider border or text band pushes aside the photos it would cover, if they were clear of it before. */
export function withRoom(doc, more) {
  const page = pageOf(doc.format, doc.orient), next = { ...doc, ...more }, was = areas(doc, page).free, now = areas(next, page).free
  const hold = (at, size, lo, hi) => (size > hi - lo ? (lo + hi) / 2 : Math.max(lo + size / 2, Math.min(hi - size / 2, at)))
  next.photos = doc.photos.map((p) => {
    const b = boundsOf(p), q = { ...p }
    if (b.x >= was.x - .01 && b.x + b.w <= was.x + was.w + .01) q.x = hold(p.x, b.w, now.x, now.x + now.w)
    if (b.y >= was.y - .01 && b.y + b.h <= was.y + was.h + .01) q.y = hold(p.y, b.h, now.y, now.y + now.h)
    return q
  })
  return next
}

/** New paper: what is on it keeps its size and its relative position, the map keeps its framing. */
export function withPage(doc, format, orient) {
  const a = pageOf(doc.format, doc.orient), b = pageOf(format, orient), fx = b.W / a.W, fy = b.H / a.H
  const turned = doc.orient !== orient, from = areas(doc, a).free, to = areas(doc, b).free
  // Photos keep their place on the map's part of the page, so that none slides over the texts.
  const move = (p) => {
    const q = { ...p, x: to.x + (p.x - from.x) / from.w * to.w, y: to.y + (p.y - from.y) / from.h * to.h }
    const was = boundsOf(p), box = boundsOf(q), hold = (at, size, lo, hi) => (size > hi - lo ? (lo + hi) / 2 : Math.max(lo + size / 2, Math.min(hi - size / 2, at)))
    if (was.x >= from.x && was.x + was.w <= from.x + from.w) q.x = hold(q.x, box.w, to.x, to.x + to.w)
    if (was.y >= from.y && was.y + was.h <= from.y + from.h) q.y = hold(q.y, box.h, to.y, to.y + to.h)
    return q
  }
  const next = {
    ...doc, format, orient, photos: doc.photos.map(move),
    texts: Object.fromEntries(Object.entries(doc.texts).map(([k, t]) => [k, t.x == null ? t : { ...t, x: t.x * fx, y: t.y * fy, w: t.w == null ? null : t.w * fx }])),
  }
  next.view = clampView(turned ? { ...doc.view, s: doc.view.s * Math.max(1, Math.max(a.W / b.W, a.H / b.H)) } : doc.view, b)
  return next
}

/**
 * Versions 0.6 to 0.8 had a framed style, a look of its own with a wide margin. A poster that wears it takes back the look
 * it had before, or else the first one. The margin stays, and so does what the user chose for the route.
 */
function unframed(doc) {
  const { framed: _, margin: __, ...kept } = doc.kept ?? {}
  if (!/^framed_/.test(doc.style)) return doc.kept ? { ...doc, kept } : doc
  // With both remembered nothing says which came last: the theme, as every poster starts with a classic style.
  const back = [kept.theme, kept.classic].find((k) => STYLES[k?.style]), style = back?.style ?? 'light', st = STYLES[style]
  const look = { ...(back ?? classicLook(doc, st)) }, own = doc.route, chosen = (v, usual, then) => (v === usual ? then : v)
  if (back && back.paper !== `${doc.format}/${doc.orient}`) look.texts = mapValues(look.texts, (t) => ({ ...t, x: null, y: null, w: null }))
  look.route = {
    ...look.route, color: chosen(own.color, '#e0482f', look.route.color), markerColor: chosen(own.markerColor, '#18181b', look.route.markerColor),
    line: own.line === 'hidden' ? 'hidden' : look.route.line, marker: own.marker === 'none' ? 'none' : look.route.marker,
  }
  return { ...withRoom({ ...wear({ ...doc, style, ...reframe(doc, FRAME.outline.color, frameColor(st)) }, look), band: doc.band }, { band: { ...look.band } }), kept }
}

/** A saved poster read back, with whatever a newer version of the plugin added. */
export function openPoster(saved, trip) {
  const base = newPoster({ ...trip, frame: null }) // the user's usual frame is for new posters only
  const doc = { ...base, gps: false, ...saved, band: { ...base.band, ...saved.band }, route: { ...base.route, ...saved.route } }
  doc.route.legs = { ...base.route.legs, ...saved.route?.legs }
  doc.texts = Object.fromEntries(Object.entries(base.texts).map(([k, t]) => [k, { ...t, ...(k === 'dates' && { auto: false }), ...saved.texts?.[k] }]))
  return settled(unframed(doc), trip)
}

export class History {
  constructor(doc) { this.past = []; this.future = []; this.doc = doc; this.key = null }
  /** Changes with the same key, such as one drag or one typed text, are undone together. */
  set(doc, key = null) {
    if (doc === this.doc) return
    if (!key || key !== this.key) { this.past.push(this.doc); if (this.past.length > 100) this.past.shift() }
    this.key = key
    this.future = []
    this.doc = doc
  }
  seal() { this.key = null }
  /** Changes every state that came after `since`: what goes on while the user edits stays one step to undo. */
  amend(since, fn) {
    const from = this.past.indexOf(since) + 1
    this.past = this.past.map((d, i) => (i < from ? d : fn(d)))
    this.future = this.future.map(fn)
    this.doc = fn(this.doc)
  }
  /** Takes out the state that follows `since`, once `amend` has emptied it. */
  drop(since) {
    const i = this.past.indexOf(since)
    if (i < 0) return
    if (i + 1 < this.past.length) this.past.splice(i + 1, 1)
    else this.doc = this.past.pop()
    this.key = null
  }
  undo() { if (this.past.length) { this.future.push(this.doc); this.doc = this.past.pop(); this.key = null } }
  redo() { if (this.future.length) { this.past.push(this.doc); this.doc = this.future.pop(); this.key = null } }
}
export { toPage }
