// A poster without a trip. Its name, dates and steps are kept in the poster itself, so that undo, saving and reopening
// take care of them, and the rest of the plugin is given something shaped like a trip.
import { fitTrip, newPoster, stepFor, withDates, withView } from './doc.js'
import { onMap } from './draw.js'
import { near, project, toPage } from './geo.js'
import { withoutLegsOf } from './legs.js'
import { pageOf } from './print.js'

export const MAX_STEPS = 100

const made = new WeakMap() // steps of the poster -> steps as those of a trip
function stepsOf(list) {
  if (!made.has(list)) made.set(list, list.map((s) => ({ key: s.key, place: s.key, name: s.name, lat: s.lat, lng: s.lng, day: null, date: null, until: null, planned: true, by: null })))
  return made.get(list)
}
/** `trip` as the server gives it, always telling what `current()`, the poster as it is now, holds. */
export const freeTrip = (trip, current) => ({
  ...trip,
  get trip() { const { name, start, end } = current().free; return { ...trip.trip, title: name, start, end: end ?? start } },
  get steps() { return stepsOf(current().free.steps) },
})
/** The same for a poster that is not shown yet. */
export const tripOf = (doc) => freeTrip({ trip: {}, files: [] }, () => doc)

export function newFree({ name, start = null, end = null }, { frame, dates }) {
  const free = { name, start, end, steps: [] }
  return { ...newPoster({ trip: { title: name }, steps: [], frame }, { dates }), free }
}
/** Other dates, or none; the text that gives them follows, unless it was written by hand. */
export function withPeriod(doc, { start, end }, text) {
  const next = withDates({ ...doc, free: { ...doc.free, start: start || null, end: end || null } }, text), t = next.texts.dates
  return t.auto && !text ? { ...next, texts: { ...next.texts, dates: { ...t, text: '' } } } : next
}

const sameView = (a, b) => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.s / b.s - 1) < 1e-6
/**
 * Adds a step at the end. The map is framed on the steps again as long as the user has not framed it, or when the new one is
 * out of sight. `still`: chosen on the map itself, which then does not move.
 */
export function withStep(doc, step, { recorded, still } = {}) {
  const page = pageOf(doc.format, doc.orient), fit = (d) => fitTrip(d, tripOf(d), page, recorded), { free } = doc
  const next = { ...doc, free: { ...free, steps: [...free.steps, step] } }
  if (still) return next
  const m = project(step.lat, step.lng)
  m.x = near(m.x, doc.view.x)
  return !onMap(doc, page)(toPage(m, doc.view, page)) || sameView(doc.view, free.steps.length ? fit(doc) : fit({ ...doc, view: null })) ? withView(next, tripOf(next), fit(next)) : next
}
export function withoutStep(doc, key) {
  const { [key]: _, ...own } = doc.steps
  const next = { ...doc, steps: own, route: withoutLegsOf(doc.route, key), free: { ...doc.free, steps: doc.free.steps.filter((s) => s.key !== key) } }, trip = tripOf(next)
  // A photo that knows where it was taken goes to another step; nothing says where the others belong.
  return { ...next, photos: doc.photos.map((p) => (p.step === key ? { ...p, step: p.lat == null ? null : stepFor(p, trip) } : p)) }
}
export function withStepMoved(doc, key, by) {
  const steps = [...doc.free.steps], i = steps.findIndex((s) => s.key === key), to = i + by
  if (i < 0 || !steps[to]) return doc
  ;[steps[i], steps[to]] = [steps[to], steps[i]]
  return { ...doc, free: { ...doc.free, steps } }
}

/** "48.636, -1.511" typed instead of a name, also with the decimal commas of French: "48,636 ; -1,511". */
export function readPosition(text) {
  const m = /^\s*(-?\d{1,2}(?:[.,]\d+)?)\s*°?\s*(?:[;/\s]|,\s)\s*(-?\d{1,3}(?:[.,]\d+)?)\s*°?\s*$/.exec(text) ?? /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text)
  if (!m) return null
  const [lat, lng] = m.slice(1).map((v) => Number(v.replace(',', '.')))
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null
}
