import { normaliseTrack } from '../server/lib/track.js'
import { ApiError, call, fromBase64, sendAsset, sendExport, toBase64 } from './api.js'
import { History, MAX_PHOTOS, fitTrip, frameAll, framed, hasOwnColours, newPhoto, newPoster, openPoster, overlapping, placePhotos, settled, stepFor, withDates, withGps, withPage, withRoom, withShape, withStyle, withView } from './doc.js'
import { button, errorText, h, icon, iconButton } from './dom.js'
import { TEXTS, anchors, areas, hasLine, isWorld, drawLink, drawMap, drawOver, drawPhoto, drawUnder, layoutTexts, legsOf, nameAt, onMap, photoSpot, shapeOf, shownSteps, styleOf, wordsOf, worldColor } from './draw.js'
import { readExif } from './exif.js'
import { MAX_STEPS, freeTrip, newFree, readPosition, withPeriod, withStep, withStepMoved, withoutStep } from './free.js'
import { clampView, fitView, tilesFor, unproject, unwrap } from './geo.js'
import { readGpx } from './gpx.js'
import { ago, dateRange, language, mapLanguage, setLocale, shortDate, t, words } from './i18n.js'
import { TRANSPORTS } from './icons.js'
import { immichDialog } from './immich.js'
import { LABEL_TEXT, ON_LINE, closestAt, farFrom, labelOf, ownLooks, pointAt, withLeg, withSameLegs } from './legs.js'
import { buildPdf, pngWithDpi } from './pdf.js'
import { preview, shrink } from './pictures.js'
import { FORMATS, LOW_DPI, SIZES, boundsOf, boxOf, pageOf, photoDpi } from './print.js'
import { SHAPES, outline } from './shapes.js'
import { CLASSICS, FONTS, STYLES, familyOf, fontOf } from './styles.js'
import { tileSource } from './tiles.js'
import { each, lane } from './work.js'

const root = document.getElementById('app')
const tiles = tileSource()
const IN_TREK = location.pathname.startsWith('/plugin-frame/')
const HOPELESS = /^(userFull|storeFull|signedOut|offline|immich\.(badKey|noPermission|hostNotAllowed|privateBlocked|unreachable|timeout))$/ // the next photo would fail too
const PREVIEW = 900 // longest side of the copies drawn while editing
const IMPORT = 2600 // longest side kept of a photo added from a computer or from Immich: 22 cm at 300 dpi

const fromImmich = lane(2) // the next photo arrives while the last one is worked on

let host = null // last trek:context
let ed = null // the open editor
let openToken = 0

const uid = () => Math.random().toString(36).slice(2, 10)

// ---- start -----------------------------------------------------------------------------------

trek.onContext((c) => {
  const first = !host, moved = host && host.tripId !== c.tripId, phone = isPhone()
  host = c
  const relabel = setLocale(c.formats?.locale || c.locale)
  document.documentElement.lang = language()
  if (first || moved) start()
  else if (relabel || phone !== isPhone()) (ed ? ed.build() : start())
})
const isPhone = () => host?.viewport?.formFactor === 'phone' || innerWidth < 640
const start = () => (host.tripId ? openTrip(Number(host.tripId)) : showTrips())

const center = (...c) => root.replaceChildren(h('.center', {}, ...c))
const spinner = () => h('i.spin', { 'aria-hidden': 'true' })
const failure = (e, again) => center(h('p.error', { role: 'alert' }, errorText(e)), button(t('retry'), again))

/** Which version is installed. Part of the page only: posters are drawn on their own canvas. */
const versionTag = () => { const text = t('version', { n: __VERSION__ }); return h('span.version', { title: text }, h('span', { 'aria-hidden': 'true' }, `v${__VERSION__}`), h('span.sr', {}, text)) } // set by scripts/build.mjs

async function showTrips() {
  const token = ++openToken
  ed?.close(); ed = null
  center(h('p.soft', { role: 'status' }, t('loading')))
  let data
  try { data = await call('/trips') } catch (e) { if (token === openToken) failure(e, showTrips); return }
  if (token !== openToken) return
  const trips = [...data.trips].sort((a, b) => String(b.poster ?? '').localeCompare(String(a.poster ?? '')) || String(b.start ?? '').localeCompare(String(a.start ?? '')))
  root.replaceChildren(h('.pick.trek-scroll', {}, h('div', {},
    h('.head', {}, h('h1', {}, t('choose')), versionTag()), h('p.soft', {}, t('chooseHint')),
    h('button.blank', { type: 'button', id: 'new-free', onclick: () => createFree(data.frame) }, icon('plus'), h('span', {}, h('strong', {}, t('free.title')), h('span.soft.small', {}, t('free.hint')))),
    data.free.length > 0 && [h('h2', {}, t('free.list')), h('ul.trips-free', {}, data.free.map(freeRow))],
    !trips.length && [h('h2', {}, t('noTrips')), h('p.soft', {}, t('noTripsHint'))],
    data.free.length > 0 && trips.length > 0 && h('h2', {}, t('free.trips')),
    trips.length > 0 && h('ul.trips', {}, trips.map((x) => h('li', {}, h('button', { type: 'button', onclick: () => openTrip(x.id) },
      h('strong', {}, x.title || t('untitled')),
      h('span.soft.small', {}, [dateRange(x.start, x.end) || t('noDates'), x.places != null && t('places', { n: x.places }), x.poster && t('edited', { d: ago(x.poster) })].filter(Boolean).join(' · ')),
      h('span.go', {}, t(x.poster ? 'resume' : 'start')))))),
    data.orphans > 0 && h('.orphans', {}, h('span.soft.small', {}, t('orphans', { n: data.orphans })),
      h('button.linkish', { type: 'button', onclick: async () => { try { await call('/orphans/delete', {}) } catch (e) { trek.notify('error', errorText(e)) } showTrips() } }, t('orphansDelete'))))))
}

// -- posters without a trip

/** A small window with fields. `onok` throws what is wrong with them. Not a form: TREK's frame does not let forms be sent. */
function askFor(title, label, content, onok) {
  const wrong = h('p.error', { role: 'alert', hidden: true })
  const ok = button(label, async () => {
    ok.disabled = true
    try { await onok(); dlg.close() } catch (e) { wrong.hidden = false; wrong.textContent = e instanceof ApiError ? errorText(e) : e.message; ok.disabled = false; if (!(e instanceof ApiError) && !e.said) console.error(e) }
  }, 'primary', { id: 'ask-ok' })
  const dlg = h('dialog', { 'aria-labelledby': 'ask-title', onclose: () => dlg.remove(), onkeydown: (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !ok.disabled) { e.preventDefault(); ok.click() } } },
    h('h2', { id: 'ask-title' }, title), h('.stack', {}, content, wrong, h('.end', {}, button(t('cancel'), () => dlg.close(), 'ghost'), ok)))
  document.body.append(dlg)
  dlg.showModal()
}
const labelled = (label, input) => h('.field.tall', {}, h('label', { htmlFor: input.id }, label), input)
const nameBox = (value) => h('input.trek-input', { id: 'ask-name', value, maxLength: 200 })
/** Two dates, both optional unless `needed`. */
function periodBoxes({ start, end } = {}, needed) {
  const from = h('input.trek-input', { type: 'date', id: 'ask-from', value: start ?? '' }), to = h('input.trek-input', { type: 'date', id: 'ask-to', value: end ?? '' })
  return {
    boxes: h('.two', {}, labelled(t('free.from'), from), labelled(t('free.to'), to)),
    read() {
      const s = from.value || to.value || null, e = to.value || null
      if ((needed && !s) || (s && e && e < s)) throw Object.assign(new Error(t(s ? 'free.badDates' : 'free.needDates')), { said: true })
      return { start: s, end: e }
    },
  }
}
function createFree(frame) {
  const name = nameBox(''), period = periodBoxes()
  name.placeholder = t('free.title')
  askFor(t('free.createTitle'), t('free.go'), [labelled(t('free.name'), name), h('p.note', {}, t('free.nameHint')), period.boxes, h('p.note', {}, t('free.datesHint'))], async () => {
    const dates = period.read()
    const { id } = await call('/free', { doc: newFree({ name: name.value.trim() || t('free.title'), ...dates }, { frame, dates: dateRange(dates.start, dates.end) }) })
    openTrip(id)
  })
}
function freeRow(x) {
  const name = x.name || t('free.title')
  const act = (kind, onclick) => iconButton(kind, t('free.actions', { a: t(`free.${kind}`), n: name }), onclick, { 'data-act': kind })
  return h('li', { 'data-free': x.id }, h('button', { type: 'button', onclick: () => openTrip(x.id) }, h('strong', {}, name),
    h('span.soft.small', {}, [dateRange(x.start, x.end), t('free.steps', { n: x.steps }), t('edited', { d: ago(x.updated) })].filter(Boolean).join(' · ')), h('span.go', {}, t('resume'))),
  act('rename', () => { const box = nameBox(name); askFor(t('free.renameTitle'), t('free.save'), labelled(t('free.name'), box), async () => { await call('/free/rename', { id: x.id, name: box.value.trim() || name }); await showTrips() }); box.select() }),
  act('remove', async () => { if (await removeFree(x.id, name)) showTrips() }))
}
async function removeFree(id, name) {
  if (!(await trek.confirm({ title: t('free.removeThis'), message: t('free.removeAsk', { n: name }), confirmLabel: t('free.remove'), cancelLabel: t('cancel'), danger: true }))) return false
  try { await call('/poster/reset', { trip: id }); return true } catch (e) { trek.notify('error', errorText(e)); return false }
}

async function openTrip(id) {
  const token = ++openToken
  ed?.close(); ed = null
  center(h('p.soft', { role: 'status' }, t('loading')))
  try {
    const trip = await call(`/trip?trip=${id}`)
    if (token !== openToken) return
    ed = editor(trip)
    ed.build()
    ed.load()
  } catch (e) {
    if (token === openToken) failure(e, () => openTrip(id))
    if (!(e instanceof ApiError)) console.error(e)
  }
}

// ---- editor ----------------------------------------------------------------------------------

function editor(given) {
  const tripId = given.trip.id, free = tripId < 0 // without a trip: steps, name and dates are in the poster
  let hist = null
  const trip = free ? freeTrip(given, () => hist?.doc ?? given.poster.doc) : given
  const isNew = !trip.poster
  const tripDates = (lang) => dateRange(trip.trip.start, trip.trip.end, lang)
  const fresh = () => newPoster(trip, { dates: tripDates() })
  hist = new History(withDates(trip.poster ? openPoster(trip.poster.doc, trip) : fresh(), tripDates()))
  const images = new Map() // photo id -> { blob, preview, error }
  let rev = trip.poster?.rev ?? 0
  let tab = free && !trip.steps.length ? 'route' : 'photos', sel = null, state = 'saved', note = null, noteId = 0, busy = null, picker = null, chosenStep = ''
  let job = null // the photos being added: { total, done, failed, share, stop, was, ours, ids }
  let resetting = false
  let sheet = null // on a phone, what is open under the poster: 'labels' of the legs, or 'edit' for a poster without a trip
  let hunt = { q: '', list: null, error: '', busy: false } // the search for a place
  let picking = false // a click on the map adds a step
  let opening = null // the photos read when the poster opens: { n, of }
  let recorded = null, mapState = 'ok', closed = false
  let ui = {}
  const hidden = Object.values(hist.doc.steps).filter((s) => s.hidden).length
  if (free) { if (!trip.steps.length && !hist.doc.photos.length) note = { text: t('free.begin') } } else if (!trip.steps.length) note = { text: t('emptyTrip') }
  else if (!trip.steps.some((s) => s.planned)) note = { text: t('noPlanned') }
  else if (isNew && hidden) note = { text: t('thinned', { n: hidden }) }

  const doc = () => hist.doc
  const isBusy = () => Boolean(busy || job)
  const page = () => pageOf(doc().format, doc().orient)
  const photo = () => (sel?.type === 'photo' ? doc().photos.find((p) => p.id === sel.id) : null)
  const steps = () => shownSteps(doc(), trip, page(), doc().view)
  const legs = () => legsOf(doc(), page(), doc().view, steps(), recorded, trip.travel)
  const isShown = (s) => !(doc().steps[s.key]?.hidden ?? !s.planned)

  // -- changes and saving

  let saveTimer, saving = null, lastSaved = hist.doc, lastFrame = hist.doc.frame
  function change(next, { key = null, map = false, panel = false } = {}) {
    if (next === doc()) return
    hist.set(settled(next, trip), key)
    after({ map, panel })
  }
  function after({ map = false, panel = false } = {}) {
    if ((sel?.type === 'photo' && !photo()) || (sel?.type === 'leg' && !editable().some((l) => l.key === sel.id))) { sel = null; panel = true }
    if (map) layout()
    draw(map)
    if (panel) buildPanel()
    refreshBar()
    if (doc() !== lastSaved) { setState('saving'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 900) }
  }
  const patch = (part, more, opt) => change({ ...doc(), [part]: { ...doc()[part], ...more } }, opt)
  const patchLeg = (key, more, opt) => { const leg = legs().find((l) => l.key === key); if (leg) change({ ...doc(), route: withLeg(doc().route, leg, more) }, opt) }
  const patchPhoto = (id, more, opt) => change({ ...doc(), photos: doc().photos.map((p) => (p.id === id ? { ...p, ...(typeof more === 'function' ? more(p) : more) } : p)) }, opt)

  async function save() {
    clearTimeout(saveTimer)
    if (saving) { await saving; if (doc() === lastSaved || closed === 'lost') return }
    const sent = doc()
    saving = call('/poster', { trip: tripId, doc: sent, rev, prefer: sent.frame !== lastFrame }).then((r) => {
      rev = r.rev; lastSaved = sent; lastFrame = sent.frame
      if (doc() === sent) setState('saved')
      else saveTimer = setTimeout(save, 600)
    }, (e) => { setState(e.code === 'savedElsewhere' ? 'conflict' : 'unsaved', errorText(e)) }).finally(() => { saving = null })
    return saving
  }
  function setState(s, why = '') {
    state = s
    if (!ui.state) return
    ui.state.replaceChildren(s === 'saved' ? t('saved') : s === 'saving' ? t('saving') : h('span.error', { role: 'alert' }, `${t('unsaved')}. ${why} `,
      h('button.linkish', { type: 'button', onclick: s === 'conflict' ? () => openTrip(tripId) : save }, t(s === 'conflict' ? 'reload' : 'retry'))))
  }
  const flush = () => { if (doc() !== lastSaved && state !== 'conflict') save() }
  const onHide = () => { if (document.visibilityState === 'hidden') flush() }
  document.addEventListener('visibilitychange', onHide)
  addEventListener('pagehide', flush)

  function undo(back) {
    if (back && job?.was && hist.past.at(-1) === job.was) return stopAdding() // undoing photos that are still coming means not wanting them
    if (back) hist.undo(); else hist.redo()
    after({ map: true, panel: true })
  }

  // -- drawing

  let mapView = null, mapStyle = '', mapToken = 0, frame = 0, mapTimer
  function layout() {
    if (!ui.paper) return
    const p = page(), room = ui.desk.getBoundingClientRect(), pad = isPhone() ? 12 : 26
    const k = Math.max(.05, Math.min((room.width - 2 * pad) / p.W, (room.height - 2 * pad) / p.H))
    ui.k = k
    const w = Math.round(p.W * k), hgt = Math.round(p.H * k), left = Math.round((room.width - w) / 2), top = Math.round((room.height - hgt) / 2)
    for (const el of [ui.paper, ui.grips]) Object.assign(el.style, { width: `${w}px`, height: `${hgt}px`, left: `${left}px`, top: `${top}px` })
    const dpr = Math.min(3, devicePixelRatio || 1)
    for (const c of [ui.map, ui.top]) if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hgt * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr); mapView = null }
    ui.scale = ui.top.width / p.W
  }
  const context = (canvas, k) => { const c = canvas.getContext('2d'); c.setTransform(k, 0, 0, k, 0, 0); c.clearRect(0, 0, canvas.width / k, canvas.height / k); return c }
  const scene = () => ({ doc: doc(), page: page(), view: doc().view, source: tiles, trip, recorded, lang: mapLanguage(), photoBoxes: doc().photos.filter((p) => !p.hidden).map(boundsOf) })

  function draw(map) {
    if (!ui.paper) return
    if (map) queueMap()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(paint)
  }
  function paint() {
    if (closed || !ui.top) return
    const s = scene(), c = context(ui.top, ui.scale)
    // While the map is being moved its last picture follows; it is drawn again once it stops.
    if (mapView) {
      const v = doc().view, z = mapView.s / v.s, p = s.page
      const x = (p.W / 2 * (1 - z) + (mapView.x - v.x) / v.s) * ui.k, y = (p.H / 2 * (1 - z) + (mapView.y - v.y) / v.s) * ui.k
      ui.map.style.transform = z === 1 && !x && !y ? '' : `translate(${x}px, ${y}px) scale(${z})`
    }
    ui.paper.style.background = styleOf(doc()).land
    ui.labels = drawUnder(c, s)
    const at = anchors(s.doc, s.page, s.view, steps())
    for (const p of doc().photos) drawLink(c, doc(), p, at(p))
    for (const p of doc().photos) drawPhoto(c, p, images.get(p.id)?.preview)
    drawOver(c, s)
    placeGrips(c)
    showLeg(s.page)
    if (ui.cross) { const m = mapMiddle(); Object.assign(ui.cross.style, { left: `${m.x * ui.k}px`, top: `${m.y * ui.k}px` }) }
  }
  const lookKey = () => `${doc().style}/${isWorld(doc())}`
  // A moving map waits until it stops; a new style is shown at once.
  function queueMap() { root.dataset.map = 'queued'; clearTimeout(mapTimer); mapTimer = setTimeout(renderMap, mapView && mapStyle === lookKey() ? 140 : 0) }
  async function renderMap() {
    const token = ++mapToken, wanted = () => token === mapToken && !closed
    const now = () => {
      if (!wanted() || !ui.map) return
      mapView = doc().view; mapStyle = lookKey()
      ui.map.style.transform = ''
      drawMap(context(ui.map, ui.scale), doc(), page(), mapView, tiles)
      paint()
    }
    const list = tilesFor(doc().view, page()), missing = list.filter((x) => !tiles.ready(x))
    if (!missing.length) { now(); return setMap('ok') }
    if (missing.length < list.length) now()
    setMap('loading')
    let last = 0
    const { failed } = await tiles.load(list, { wanted, progress: () => { if (performance.now() - last > 400) { now(); last = performance.now() } } })
    if (!wanted()) return
    now()
    setMap(failed ? 'failed' : 'ok')
  }
  function setMap(s) { mapState = s; root.dataset.map = s; showStatus() }
  function showStatus() {
    if (!ui.status) return
    const line = busy ? [spinner(), h('span', {}, busy)] : mapState === 'failed' ? [t('mapFailed'), h('button', { type: 'button', onclick: renderMap }, t('retry'))]
      : note ? [h('span', {}, note.text), h('button', { type: 'button', onclick: () => { note = null; showStatus() } }, t('gotIt'))]
        : opening ? [spinner(), h('span', {}, t('photosLoading', opening))] : mapState === 'loading' ? [t('mapLoading')] : null
    ui.status.hidden = !line
    if (line) ui.status.replaceChildren(...line)
  }
  /** `stay` keeps the message until it is dismissed. */
  function tell(text, stay) { note = { text }; const id = ++noteId; showStatus(); if (!stay) setTimeout(() => { if (id === noteId) { note = null; showStatus() } }, 9000) }

  /** How far the addition of photos has come: over the poster, and in the panel where it was started. */
  function showJob() {
    if (!ui.job) return
    ui.job.hidden = !job
    if (!job) { ui.job.replaceChildren(); ui.line?.remove(); ui.line = null; return }
    const text = job.total === 1 ? t('addingOne') : [t('adding', { n: job.done, of: job.total }), job.failed && t('addFailed', { n: job.failed })].filter(Boolean).join(' · ')
    const value = job.share.reduce((a, b) => a + b, 0) / job.total
    if (!ui.job.firstChild) {
      ui.job.append(spinner(), h('.grow', {}, h('span', {}), h('progress', { max: 1, 'aria-label': t('addPhotos') })), button(t('stopAdding'), stopAdding, 'secondary', { id: 'stop-adding', 'aria-label': t('stopAddingAll') }))
      say(text)
    } else if (performance.now() - job.said > 4000) say(text)
    for (const el of [ui.job, ui.line]) if (el) { el.querySelector('span').textContent = text; el.querySelector('progress').value = value }
  }
  /** For screen readers: not at every photo, they would never stop. */
  function say(text) { if (job) job.said = performance.now(); if (ui.live) ui.live.textContent = text }

  /** A glow under the selected leg, on the screen only: its own colour and stroke stay in sight. */
  function showLeg(p) {
    const leg = sel?.type === 'leg' && legs().find((l) => l.key === sel.id), path = leg?.path
    ui.glow.toggleAttribute('hidden', !path)
    if (!path) return
    ui.glow.setAttribute('viewBox', `0 0 ${p.W} ${p.H}`)
    ui.glow.firstChild.style.strokeWidth = `${(isRecorded() ? doc().route.width : leg.width) * ui.k + 9}px`
    ui.glow.firstChild.setAttribute('d', path.map((q, i) => `${!i || q.jump ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(''))
  }
  /** The legs under a point of the page, the closest first; on top of one another, the last drawn first. */
  function legsAt(q, reach) {
    if (!onMap(doc(), page())(q)) return []
    return editable().filter((l) => l.path).reverse().map((l) => ({ key: l.key, far: farFrom(l.path, q) })).filter((l) => l.far < reach / ui.k).sort((a, b) => Math.round(a.far) - Math.round(b.far)).map((l) => l.key)
  }
  /** A click on a line opens its leg. One more click there goes to the line under it. */
  function pickLeg(q, was, reach) {
    const keys = legsAt(q, reach)
    if (keys.length) select('leg', keys[(keys.indexOf(was) + 1) % keys.length])
  }

  // -- photos and texts on the paper: transparent handles over the drawing

  function placeGrips(c) {
    if (!ui.grips || (isPhone() && sheet !== 'labels')) return
    const known = new Map(legs().map((l) => [l.key, l])), k = ui.k, old = new Map([...ui.grips.children].map((el) => [el.dataset.id, el]))
    const want = [ // the labels of the legs first: they are drawn under the photos
      ...ui.labels.map((l) => ({ id: `leg:${l.key}`, l, w: l.w, h: l.h, cx: l.cx, cy: l.cy, rot: 0 })),
    ]
    if (!isPhone()) want.push(
      ...doc().photos.filter((p) => !p.hidden).map((p) => ({ id: `photo:${p.id}`, p, ...boxOf(p), cx: p.x, cy: p.y, rot: p.rot })),
      ...layoutTexts(c, doc(), page()).map((b) => ({ id: `text:${b.id}`, b, w: b.w, h: b.h, cx: b.x + b.w / 2, cy: b.y + b.h / 2, rot: 0 })),
    )
    want.forEach((w, i) => {
      let el = old.get(w.id)
      const [type, id] = w.id.split(':')
      if (!el) {
        el = h('.grip', { tabIndex: 0, role: 'button', 'data-id': w.id, onpointerdown: (e) => grab(e, type, id), onkeydown: (e) => keys(e, type, id), onfocus: () => select(type, id) })
        if (type === 'photo') el.append(...['nw', 'ne', 'sw', 'se', 'rot'].map((x) => h('i', { 'data-c': x, title: t(x === 'rot' ? 'rotate' : 'resize'), hidden: true })))
      }
      old.delete(w.id)
      const on = sel?.type === type && sel.id === id
      el.classList.toggle('on', on)
      el.setAttribute('aria-pressed', on)
      el.setAttribute('aria-label', type === 'photo' ? `${t('photoLabel', { name: w.p.name })}${stepName(w.p.step) ? `, ${t('atStep', { step: stepName(w.p.step) })}` : ''}` : type === 'leg' ? t('legs.grip', namesOf(known.get(id))) : t(`text.${id}`))
      for (const i of el.children) i.hidden = !on
      Object.assign(el.style, { width: `${w.w * k}px`, height: `${w.h * k}px`, left: `${(w.cx - w.w / 2) * k}px`, top: `${(w.cy - w.h / 2) * k}px`, transform: w.rot ? `rotate(${w.rot}deg)` : '', zIndex: on ? 999 : i + 1 }) // the selected one's handles stay within reach
      if (!el.isConnected) ui.grips.insertBefore(el, ui.grips.children[i] ?? null) // keeps the Tab order
    })
    for (const el of old.values()) el.remove()
  }
  /** The names at both ends of a leg. */
  const namesOf = (leg) => ({ a: leg.a.name, b: leg.b.name })
  const stepName = (key) => { const s = trip.steps.find((x) => x.key === key); return s ? doc().steps[key]?.name ?? s.name : '' }

  function select(type, id) {
    if (sel?.type === type && sel?.id === id) return
    hist.seal()
    sel = type ? { type, id } : null
    if (type === 'photo') tab = 'photos'
    if (type === 'text') tab = 'texts'
    if (type === 'leg') tab = 'route'
    picker = null
    buildPanel()
    draw()
  }

  function grab(e, type, id) {
    if (e.button) return
    e.stopPropagation()
    const el = e.currentTarget, corner = e.target.dataset?.c
    el.focus({ preventScroll: true })
    select(type, id)
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    const k = ui.k, key = `drag:${uid()}`, x0 = e.clientX, y0 = e.clientY
    const base = type === 'photo' ? photo() : null
    const box = type === 'text' ? layoutTexts(ui.top.getContext('2d'), doc(), page()).find((b) => b.id === id) : null
    const rect = ui.grips.getBoundingClientRect(), cx = rect.left + (base?.x ?? 0) * k, cy = rect.top + (base?.y ?? 0) * k
    const label = type === 'leg' ? ui.labels.find((l) => l.key === id) : null
    let moving = false
    const move = (ev) => {
      const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k
      if (!moving && Math.hypot(dx, dy) * k < 3) return
      moving = true
      const p = page()
      if (label) return moveLeg(id, closestAt(label.path, { x: label.cx + dx, y: label.cy + dy }), key)
      if (box) return patchText(id, { x: Math.max(8 - box.w / 2, Math.min(p.W - box.w / 2, box.x + dx)), y: Math.max(0, Math.min(p.H - box.h, box.y + dy)), w: box.w }, { key })
      if (corner === 'rot') {
        let a = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90
        if (Math.abs(a - Math.round(a / 45) * 45) < 3 || ev.shiftKey) a = Math.round(a / 15) * 15
        return patchPhoto(id, { rot: Math.round(((a + 540) % 360) - 180) }, { key })
      }
      if (corner) {
        const f = Math.hypot(ev.clientX - cx, ev.clientY - cy) / Math.max(1, Math.hypot(x0 - cx, y0 - cy))
        return patchPhoto(id, { size: Math.max(50, Math.min(p.W * 1.2, base.size * f)) }, { key })
      }
      patchPhoto(id, { x: Math.max(0, Math.min(p.W, base.x + dx)), y: Math.max(0, Math.min(p.H, base.y + dy)) }, { key })
    }
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      if (moving) { hist.seal(); buildPanel() }
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }

  const moveLeg = (id, at, key) => patchLeg(id, { at: Math.round(at * 1000) / 1000 }, { key })
  /** One step along the line, to the side the arrow points to. */
  function stepLeg(id, [x, y], by) {
    const l = ui.labels.find((q) => q.key === id)
    if (!l) return
    const now = pointAt(l.path, l.at), go = (at) => { const q = pointAt(l.path, at); return (q.x - now.x) * x + (q.y - now.y) * y }
    const [back, on] = [Math.max(0, l.at - by), Math.min(1, l.at + by)], to = go(on) >= go(back) ? on : back
    if (go(to) > .01) moveLeg(id, to, `keys:${id}`)
  }
  function hideLeg(id) { sel = null; patchLeg(id, { show: 'none' }, { panel: true }); ui.pan?.focus({ preventScroll: true }) }

  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  function keys(e, type, id) {
    const a = ARROWS[e.key], n = e.shiftKey ? 25 : 5, p = page()
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (a && type === 'leg') stepLeg(id, a, e.shiftKey ? .1 : .02)
    else if (type === 'leg' && (e.key === 'Delete' || e.key === 'Backspace')) hideLeg(id)
    else if (a && type === 'photo') patchPhoto(id, (q) => ({ x: Math.max(0, Math.min(p.W, q.x + a[0] * n)), y: Math.max(0, Math.min(p.H, q.y + a[1] * n)) }), { key: `keys:${id}` })
    else if (a) { const b = layoutTexts(ui.top.getContext('2d'), doc(), p).find((x) => x.id === id); patchText(id, { x: b.x + a[0] * n, y: b.y + a[1] * n, w: b.w }, { key: `keys:${id}` }) }
    else if (type === 'photo' && (e.key === '+' || e.key === '=' || e.key === '-')) patchPhoto(id, (q) => ({ size: Math.max(50, Math.min(p.W * 1.2, q.size * (e.key === '-' ? 1 / 1.05 : 1.05))) }), { key: `size:${id}` })
    else if (type === 'photo' && (e.key === 'Delete' || e.key === 'Backspace')) removePhoto(id)
    else if (e.key === 'Escape') { select(null); ui.pan.focus() }
    else return
    e.preventDefault()
  }
  function onKey(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && /^(text|textarea|number|search)$/.test(e.target.type)) return // the field has its own undo
    const k = e.key.toLowerCase()
    if (k === 'z' || k === 'y') { e.preventDefault(); undo(k === 'z' && !e.shiftKey) }
  }
  document.addEventListener('keydown', onKey)

  // -- map framing

  function setView(v, key = 'view') { if (!isWorld(doc())) change(withView(doc(), trip, clampView(v, page())), { key }); queueMap() }
  function zoom(f, px, py) {
    const v = doc().view, p = page(), x = px ?? p.W / 2, box = shapeOf(doc(), p)?.box, y = py ?? (box ? box.y + box.h / 2 : p.H / 2)
    const s = clampView({ ...v, s: v.s * f }, p).s
    setView({ x: v.x + (x - p.W / 2) * (v.s - s), y: v.y + (y - p.H / 2) * (v.s - s), s }, 'zoom')
  }
  function panStart(e) {
    if (e.button) return
    const was = sel?.type === 'leg' ? sel.id : null, reach = e.pointerType === 'mouse' ? 9 : 18
    select(null)
    const el = e.currentTarget, v = doc().view, k = ui.k, key = `pan:${uid()}`, rect = el.getBoundingClientRect()
    let moving = false
    el.focus({ preventScroll: true })
    el.setPointerCapture(e.pointerId)
    const move = (ev) => { if (moving ||= Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > (picking ? 5 : 2)) setView({ ...v, x: v.x - (ev.clientX - e.clientX) / k * v.s, y: v.y - (ev.clientY - e.clientY) / k * v.s }, key) }
    const up = (ev) => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); hist.seal(); if (moving || ev.type !== 'pointerup') return; const q = { x: (e.clientX - rect.left) / k, y: (e.clientY - rect.top) / k }; if (picking) addHere(q); else pickLeg(q, was, reach) }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
  }
  function panKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const a = ARROWS[e.key], v = doc().view, n = e.shiftKey ? 120 : 30
    if (a) setView({ ...v, x: v.x + a[0] * n * v.s, y: v.y + a[1] * n * v.s }, 'keys:map')
    else if (e.key === '+' || e.key === '=') zoom(1 / 1.15)
    else if (e.key === '-') zoom(1.15)
    else if (picking && e.key === 'Enter') addHere(mapMiddle())
    else if (picking && e.key === 'Escape') setPicking(false)
    else return
    e.preventDefault()
  }
  const fit = () => { if (!isWorld(doc())) change(withView(doc(), trip, fitTrip(doc(), trip, page(), recorded)), { map: true }) }

  // -- building the page

  function build() {
    if (closed) return
    if (doc() === lastSaved) hist.doc = lastSaved = withDates(doc(), tripDates()) // the language may have changed
    else hist.doc = withDates(doc(), tripDates())
    const paper = h('.paper', {}, ui.map = h('canvas'), ui.glow = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), ui.top = h('canvas'))
    ui.glow.setAttribute('class', 'glow'); ui.glow.setAttribute('aria-hidden', 'true'); ui.glow.setAttribute('hidden', ''); ui.glow.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'))
    ui.paper = paper
    ui.grips = h('.grips')
    ui.status = h('.status', { role: 'status', hidden: true })
    ui.job = h('.job', { role: 'group', 'aria-label': t('addPhotos'), hidden: true })
    ui.live = h('span.sr', { role: 'status' })
    const notices = h('.notices', {}, ui.job, ui.status, ui.live)
    const phone = isPhone()
    const pannable = !phone || sheet === 'edit'
    const overLeg = (e) => { if (e.pointerType === 'mouse' && !e.buttons) { const r = paper.getBoundingClientRect(); ui.pan.classList.toggle('leg', !picking && legsAt({ x: (e.clientX - r.left) / ui.k, y: (e.clientY - r.top) / ui.k }, 9).length > 0) } }
    ui.pan = h('.pan', sheet === 'labels' ? { onclick: (e) => { const r = paper.getBoundingClientRect(); pickLeg({ x: (e.clientX - r.left) / ui.k, y: (e.clientY - r.top) / ui.k }, sel?.type === 'leg' ? sel.id : null, 18) } } : !pannable ? {} : { tabIndex: 0, role: 'application', 'aria-label': t('mapArea'), onpointerdown: panStart, onpointermove: overLeg, onkeydown: panKey, onwheel: (e) => { e.preventDefault(); const r = paper.getBoundingClientRect(); zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * .004), (e.clientX - r.left) / ui.k, (e.clientY - r.top) / ui.k) } })
    if (pannable || sheet === 'labels') paper.append(ui.pan)
    ui.cross = free && pannable ? h('.cross', { 'aria-hidden': 'true' }) : null
    if (ui.cross) paper.append(ui.cross)
    const tools = () => h('.tools', {}, iconButton('plus', t('zoomIn'), () => zoom(1 / 1.25)), iconButton('minus', t('zoomOut'), () => zoom(1.25)), iconButton('fit', t('fit'), fit))
    const title = ui.title = h('h1', {}, trip.trip.title || t('untitled'))
    const back = !host.tripId && iconButton('back', t('trips'), async () => { flush(); if (free) await saving; showTrips() }, { id: 'back' })
    mapView = null
    if (!phone) sheet = null
    picking = false
    ui.sheet = null
    if (phone) {
      ui.desk = h('.desk', {}, paper, sheet === 'labels' && ui.grips, notices, sheet === 'edit' && tools())
      ui.state = ui.side = ui.panel = ui.undo = ui.redo = null
      const toggle = (to) => { const was = sheet; sheet = to; sel = null; build(); root.querySelector(to ? '#sheet-done' : `#${was}`)?.focus() }
      root.replaceChildren(h('.viewer', {}, h('.bar', {}, back, title, versionTag()), ui.desk, sheet
        ? h('.foot.labels', {}, h('.sheet-bar', {}, ui.state = h('span.state.soft', { role: 'status' }), h('span.space'), ui.undo = iconButton('undo', t('undo'), () => undo(true)), ui.redo = iconButton('redo', t('redo'), () => undo(false)), button(t('done'), () => toggle(null), 'primary', { id: 'sheet-done' })), ui.sheet = h('.panel', { tabIndex: -1 }))
        : h('.foot', {}, h('p.small.soft', {}, free ? t('free.editHint') : isNew && !rev ? `${t('noPoster')} ${t('phone')}` : t('phone')), h('.row', {}, free && button(t('free.edit'), () => toggle('edit'), 'secondary', { id: 'edit' }), legs().length > 0 && button(t('legs.title'), () => toggle('labels'), 'secondary', { id: 'labels' }), button(t('export'), exportDialog, 'primary', { id: 'export' })))))
      if (sheet) { buildPanel(); refreshBar(); setState(state === 'saving' ? 'saving' : 'saved') }
    } else {
      ui.desk = h('.desk', { ondragover: (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); ui.desk.classList.add('drop') } }, ondragleave: (e) => { if (e.target === ui.desk || !ui.desk.contains(e.relatedTarget)) ui.desk.classList.remove('drop') },
        ondrop: (e) => { e.preventDefault(); ui.desk.classList.remove('drop'); addFiles([...e.dataTransfer.files]) } },
      paper, ui.grips, notices, tools())
      ui.undo = iconButton('undo', t('undo'), () => undo(true)); ui.redo = iconButton('redo', t('redo'), () => undo(false))
      ui.state = h('span.state.soft', { role: 'status' })
      ui.panel = h('.panel', { role: 'tabpanel', tabIndex: -1 })
      ui.tabs = h('.tabs', { role: 'tablist', 'aria-label': t('panel'), onkeydown: (e) => {
        const names = words('tabs').map(([k]) => k), i = names.indexOf(tab) + ({ ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? 0)
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { openTab(names[(i + names.length) % names.length]); ui.tabs.querySelector('[aria-selected="true"]').focus() }
      } })
      root.replaceChildren(h('.editor', {}, h('header.bar', {}, back, title, versionTag(), h('span.space'), ui.state, ui.undo, ui.redo, button(t('export'), exportDialog, 'primary', { id: 'export' })), ui.desk, h('aside.side', { 'aria-label': t('panel') }, ui.tabs, ui.panel)))
      buildPanel()
      refreshBar()
      setState(state === 'saving' ? 'saving' : 'saved')
    }
    watch.disconnect(); watch.observe(ui.desk)
    layout()
    draw(true)
    showStatus()
    showJob()
  }
  const watch = new ResizeObserver(() => { if (ui.phone !== undefined && ui.phone !== isPhone()) { ui.phone = isPhone(); return build() } ui.phone = isPhone(); layout(); draw(!mapView) })
  function refreshBar() { if (free && ui.title) ui.title.textContent = trip.trip.title || t('untitled'); if (ui.undo) { ui.undo.disabled = !hist.past.length; ui.redo.disabled = !hist.future.length } }
  function openTab(name) { tab = name; sel = null; picker = null; buildPanel(); draw() }

  // -- panel controls

  let nextId = 0
  const field = (label, control, tall) => { const id = `f${++nextId}`; const target = control.matches?.('input,select,textarea') ? control : null; if (target?.id) return h(tall ? '.field.tall' : '.field', {}, h('label', { htmlFor: target.id }, label), control); if (target) target.id = id; return h(tall ? '.field.tall' : '.field', {}, target ? h('label', { htmlFor: id }, label) : h('span.name', {}, label), control) }
  const range = (value, min, max, step, onvalue, more) => h('input', { type: 'range', min, max, step, value, oninput: (e) => onvalue(Number(e.target.value)), onchange: () => hist.seal(), ...more })
  const color = (value, onvalue, more) => h('input', { type: 'color', value, oninput: (e) => onvalue(e.target.value), onchange: () => hist.seal(), ...more })
  const check = (label, value, onvalue, more) => h('label.check', {}, h('input', { type: 'checkbox', checked: value, onchange: (e) => onvalue(e.target.checked), ...more }), label)
  const seg = (label, options, value, onvalue, id) => { const name = `s${++nextId}`; return h('.seg', { role: 'radiogroup', 'aria-label': label }, options.map(([k, text]) => h('label', {}, h('input', { type: 'radio', name, id: id && `${id}-${k}`, value: k, checked: k === value, onchange: () => onvalue(k) }), h('span', { title: text }, text)))) }
  const choice = (options, value, onvalue, more) => h('select.trek-select', { onchange: (e) => onvalue(e.target.value), 'data-trek-native': '', ...more }, options.map(([k, text]) => h('option', { value: k, selected: k === value }, text)))
  const fontChoice = (value, onvalue) => choice(Object.entries(FONTS).map(([k, f]) => [k, f.label]), value, onvalue)
  const stepOptions = () => trip.steps.map((s, i) => [s.key, `${s.planned ? i + 1 + '. ' : ''}${doc().steps[s.key]?.name ?? s.name}${s.date ? ` (${shortDate(s.date)})` : ''}`])

  function buildPanel() {
    if (closed) return
    if (ui.sheet) return fill(ui.sheet, legPanel() ?? (sheet === 'edit' ? [aboutGroup(), addGroup(), stepsGroup()] : [allLegsGroup(), legsGroup()]))
    if (!ui.panel) return
    ui.line = ui.list = null
    ui.tabs.replaceChildren(...words('tabs').map(([k, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === tab), tabIndex: k === tab ? 0 : -1, 'data-tab': k, onclick: () => openTab(k) }, label)))
    fill(ui.panel, PANELS[tab]())
    if (ui.line) showJob()
  }
  function fill(panel, content) {
    const top = panel.scrollTop, same = panel.dataset.shown === `${tab}:${sel?.id}`
    panel.dataset.shown = `${tab}:${sel?.id}`
    const focused = panel.contains(document.activeElement) && document.activeElement.id
    panel.replaceChildren(...content.flat().filter(Boolean))
    panel.scrollTop = same ? top : 0
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true }) // the keyboard stays where it was
  }

  function photoList() {
    const list = doc().photos
    if (!list.length) return h('p.note', {}, t('noPhotos'))
    return h('ul.photos', {}, [...list].reverse().map((x) => {
      const thumb = h('canvas', { width: 104, height: 80 }), img = images.get(x.id)?.preview
      if (img) { const f = Math.max(104 / img.width, 80 / img.height); thumb.getContext('2d').drawImage(img, (104 - img.width * f) / 2, (80 - img.height * f) / 2, img.width * f, img.height * f) }
      const err = images.get(x.id)?.error
      return h('li', {}, h('button', { type: 'button', class: x.hidden ? 'off' : '', onclick: () => select('photo', x.id) }, thumb, h('span', {}, h('b', {}, x.name), h('small', {}, [err && errorText(err), x.hidden && t('hiddenTag'), stepName(x.step)].filter(Boolean).join(' · ')))))
    }))
  }

  const PANELS = {
    photos() {
      const p = photo()
      if (p) return photoPanel(p)
      if (picker) return pickerPanel()
      const list = doc().photos
      return [
        h('.group', {}, h('h2', {}, t('addPhotos')),
          h('.row', {}, fileButton(t('fromComputer'), 'image/*', true, addFiles, 'primary'), button(t('fromImmich'), () => withPeriodAsked(openImmich), 'secondary', { disabled: isBusy(), id: 'immich' }), !free && button(t('fromTrip'), () => { picker = new Set(); buildPanel() }, 'secondary', { disabled: isBusy() })),
          ui.line = job && h('.job-line', { 'aria-hidden': 'true' }, h('span'), h('progress', { max: 1 })),
          h('p.note', {}, t('dropHere')), !free && h('p.note', {}, t('journey')),
          trip.steps.length > 1 && field(t('defaultStep'), choice([['', t('automatic')], ...stepOptions()], chosenStep, (v) => { chosenStep = v }), true),
          check(t('gps'), doc().gps, setGps, { id: 'gps' }), h('p.note', {}, t('gpsHint'))),
        frameGroup(),
        h('.group', {}, h('h2', {}, t('yourPhotos')),
          ui.list = photoList(),
          list.length > 1 && button(t('arrange'), () => arrange(), 'secondary')),
      ]
    },
    route: () => legPanel() ?? routePanel(),
    map() {
      const d = doc()
      return [
        free && h('.group', {}, h('h2', {}, t('free.area')), h('p.note', {}, t('free.areaHint')), placeSearch(goTo, 'free.center')),
        h('.group', {}, h('h2', {}, t('style')), h('h3', {}, t('classics')), swatches(words('styles'))),
        h('.group', {}, h('h3', {}, t('posters')), h('p.note', {}, t('postersHint')), swatches(words('themes'))),
        h('.group', {}, check(t('mapNames'), d.labels, (v) => change({ ...doc(), labels: v }), { disabled: !styleOf(d).text }), check(t('roads'), d.roads, (v) => change({ ...doc(), roads: v }, { map: true }), { disabled: !styleOf(d).road }), button(t('fit'), fit), h('p.note', {}, t('stageHint'))),
      ]
    },
    shape() {
      const d = doc(), kind = d.shape?.kind ?? 'none'
      return [
        h('.group', {}, h('h2', {}, t('mapShape')), h('p.note', {}, t('shapeHint')), swatches(words('mapShapes'), kind, applyShape, shapeSwatch, 'shape'),
          d.shape && !isWorld(d) && check(t('shapeLine'), hasLine(d), (v) => change({ ...doc(), shape: { ...doc().shape, line: v } }), { id: 'shape-line' })),
      ]
    },
    texts() {
      const d = doc(), order = sel?.type === 'text' ? [sel.id, ...TEXTS.filter((x) => x !== sel.id)] : TEXTS
      return [
        ...order.map((id) => {
          const x = d.texts[id], set = (more, opt) => patchText(id, more, opt)
          return h('.group', { 'data-text': id }, h('h2', {}, t(`text.${id}`)),
            id === 'coords' ? h('p.note', { id: 'coords' }, wordsOf(d, id), h('br'), t('coordsHint')) : h(id === 'title' || id === 'description' ? 'textarea.trek-textarea' : 'input.trek-input', { value: x.text, rows: 2, maxLength: 1500, 'aria-label': t(`text.${id}`), oninput: (e) => set({ text: e.target.value, ...(id === 'dates' && { auto: false }) }, { key: `text:${id}` }), onchange: () => hist.seal() }),
            check(t('showText'), x.on, (v) => set({ on: v })),
            field(t('font'), fontChoice(x.font, (v) => set({ font: v }))),
            field(t('size'), range(x.size, 12, 150, 1, (v) => set({ size: v }, { key: `tsize:${id}` }))),
            field(t('color'), h('.row', {}, color(x.color, (v) => set({ color: v }, { key: `tcolor:${id}` })), check(t('bold'), x.bold, (v) => set({ bold: v })))),
            field(t('spacing'), range(x.spacing, 0, .5, .01, (v) => set({ spacing: v }, { key: `tspace:${id}` }))),
            id !== 'coords' && check(t('caps'), x.caps, (v) => set({ caps: v })),
            id === 'title' && check(t('rule'), d.rule, (v) => change({ ...doc(), rule: v }), { id: 'rule' }),
            field(t('align'), seg(t('align'), words('aligns'), x.align, (v) => set({ align: v }))),
            x.x != null && button(t('moved'), () => { set({ x: null, y: null, w: null }, { panel: true }) }))
        }),
        h('.group', {}, h('h2', {}, t('band')), seg(t('band'), words('bands'), d.band.pos, (v) => change(withRoom(doc(), { band: { ...doc().band, pos: v } }), { map: true, panel: true })),
          d.band.pos !== 'none' && field(t('height'), range(d.band.h, 100, 520, 5, (v) => change(withRoom(doc(), { band: { ...doc().band, h: v } }), { key: 'band' }))),
          d.band.pos !== 'none' && field(t('color'), color(d.band.color, (v) => patch('band', { color: v }, { key: 'bandcolor' }))),
          d.band.pos !== 'none' && check(t('fade'), d.band.fade, (v) => patch('band', { fade: v }), { id: 'fade' }),
          h('p.note', {}, t('textHint'))),
      ]
    },
    page() {
      const d = doc(), kind = d.border === 0 ? 'none' : d.border < 40 ? 'thin' : 'wide'
      return [
        h('.group', {}, field(t('format'), choice(Object.entries(FORMATS).map(([k, f]) => [k, f.hint ? `${f.label} (${f.hint})` : f.label]), d.format, (v) => change(withPage(doc(), v, doc().orient), { map: true, panel: true }), { id: 'format' }), true),
          field(t('orient'), seg(t('orient'), words('orients'), d.orient, (v) => change(withPage(doc(), doc().format, v), { map: true, panel: true })), true),
          field(t('border'), seg(t('border'), words('borders'), kind, (v) => change(withRoom(doc(), { border: { none: 0, thin: 24, wide: 52 }[v] }), { map: true, panel: true })), true),
          d.border > 0 && field(t('color'), color(d.borderColor, (v) => change({ ...doc(), borderColor: v }, { key: 'border' }))),
          field(t('credit'), seg(t('credit'), words('credits'), d.credit, (v) => change({ ...doc(), credit: v }), 'credit'), true), h('p.note', {}, t('creditHint'))),
        free ? h('.group', {}, h('p.note', {}, t('free.removeHint')), button(t('free.removeThis'), removeThis, 'danger', { id: 'remove-free' }))
          : h('.group', {}, h('p.note', {}, t('startOverHint')), button(t('startOver'), startOver, 'danger')),
      ]
    },
  }

  /** What photos added from now on look like. */
  function frameGroup() {
    const f = doc().frame, set = (more, opt) => { patch('frame', more, opt); show() }
    const previews = words('shapes').map(([k, label]) => [k, label, h('span')])
    const show = () => { for (const [k, , box] of previews) box.replaceChildren(framePreview(k, doc().frame.outline)) }
    show()
    const outline = (more, opt) => set({ outline: { ...doc().frame.outline, ...more } }, opt)
    return h('.group', { id: 'frame' }, h('h2', {}, t('frame')),
      h('.frames', { role: 'radiogroup', 'aria-label': t('frame') }, previews.map(([k, label, box]) => h('label', {}, h('input', { type: 'radio', name: 'frame', id: `frame-${k}`, value: k, checked: k === f.shape, onchange: () => set({ shape: k }, { panel: true }) }), box, label))),
      f.shape !== 'polaroid' && field(t('outline'), h('.pair', {}, seg(t('outline'), words('outlines'), String(f.outline.width), (v) => outline({ width: Number(v) }, { panel: true }), 'frame-outline'),
        f.outline.width > 0 && h('input', { type: 'color', id: 'frame-color', value: f.outline.color, 'aria-label': t('outlineColor'), oninput: (e) => outline({ color: e.target.value }, { key: 'framecolor' }), onchange: () => hist.seal() }))),
      field(t('size'), seg(t('size'), ['S', 'M', 'L'].map((x) => [x, x]), f.size, (v) => set({ size: v }), 'frame-size')),
      h('p.note', {}, t('frameHint')),
      button(t('frameAll'), applyFrame, 'secondary', { id: 'frame-all', disabled: !doc().photos.length || isBusy() }))
  }
  function applyFrame() {
    const before = overlapping(doc())
    hist.seal()
    change(frameAll(doc()), { panel: true })
    hist.seal()
    const n = overlapping(doc())
    tell(n > before ? t('frameOverlap', { n }) : t('frameDone'))
  }

  /** One Tab stop for the group: the arrows move among the styles, Enter or Space applies one. */
  function swatches(list, value = doc().style, apply = applyStyle, draw = swatch, name = 'style') {
    const on = list.findIndex(([k]) => k === value)
    const items = list.map(([k, label], i) => h('button', { type: 'button', id: `${name}-${k}`, 'aria-pressed': String(i === on), [`data-${name}`]: k, tabIndex: i === Math.max(0, on) ? 0 : -1, onclick: () => apply(k) }, draw(k), label))
    return h('.swatches', { role: 'group', onkeydown: (e) => {
      const i = items.indexOf(e.target), to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + 3, ArrowUp: i - 3, Home: 0, End: items.length - 1 }[e.key]
      if (i < 0 || !items[to]) return
      e.preventDefault()
      for (const x of items) x.tabIndex = -1
      items[to].tabIndex = 0; items[to].focus()
    } }, items)
  }
  function applyShape(kind) {
    const before = overlapping(doc())
    hist.seal()
    change(withShape(doc(), trip, kind === 'none' ? null : kind, recorded), { map: true, panel: true })
    hist.seal()
    const n = overlapping(doc())
    if (n > before) tell(t('shapeOverlap', { n }))
  }
  /** The shape in the colours the poster has now. */
  function shapeSwatch(kind) {
    const c = styleOf(doc()), paper = doc().band.color, s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = SHAPES[kind] && hasLine({ ...doc(), shape: { ...doc().shape, kind } })
    s.setAttribute('viewBox', '0 0 96 64'); s.setAttribute('aria-hidden', 'true')
    const map = `<rect width="96" height="64" fill="${c.water}"/><path d="M0 0h58c-6 10 6 16 0 26s-20 8-18 20 12 12 10 18H0z" fill="${c.land}"/><path d="M12 54C24 24 48 44 78 14" fill="none" stroke="${doc().route.color}" stroke-width="2.4" stroke-linecap="round"/>`
    const d = SHAPES[kind] && `M${outline(kind, { x: 20, y: 4, w: 56, h: 56 }).points.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}z`, id = `cut-${kind}`
    s.innerHTML = kind === 'none' ? map : `<rect width="96" height="64" fill="${paper}"/>` + (kind === 'world'
      ? `<path fill="${worldColor(doc())}" d="M8 15l12-6 16 1-5 7-6 3-2 6 5 5-4 1-7-7-3-6zM29 33l8 2 5 5-5 6-3 10-3-2-1-10-3-5zM38 7l8-1-3 6-4 1zM47 17l5-6 6 1 12-4 16 4-3 6-5 1-3 6-4 2-2 5-4-6-4 5-3-6-5-2-5 1zM47 26l9 0 5 7-5 8-3 8-4-1-2-9-5-5zM74 41l7-1 4 6-4 4-8-3z"/>`
      : `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${map}</g>${line ? `<path d="${d}" fill="none" stroke="${doc().texts.title.color}" stroke-width="1.2"/>` : ''}`)
    return s
  }
  function applyStyle(name) {
    const was = doc(), usual = was.frame === lastFrame
    if (was.style === name) return
    hist.seal()
    change(withStyle(was, name, ['en', 'fr'].map(tripDates)), { map: true, panel: true })
    hist.seal()
    if (usual) lastFrame = doc().frame // the style changed its colour, not the user's habit
    if (familyOf(was.style) !== familyOf(name) && hasOwnColours(was)) tell(t('ownColours'))
  }

  function photoPanel(p) {
    const id = p.id, set = (more, opt) => patchPhoto(id, more, opt), i = doc().photos.findIndex((x) => x.id === id), last = doc().photos.length - 1
    const move = (to) => { const list = doc().photos.filter((x) => x.id !== id); list.splice(to, 0, p); change({ ...doc(), photos: list.map((x) => (x.id === id ? photo() : x)) }, { panel: true }) }
    const dpi = photoDpi(p, page()), near = Object.entries(SIZES).find(([, v]) => Math.abs(v - p.size) < 1)?.[0]
    const crop = (more, key) => set((q) => ({ crop: { ...q.crop, ...more } }), { key: `${key}:${id}` })
    const outline = (more, key) => set((q) => ({ outline: { ...q.outline, ...more } }), { key: `${key}:${id}` })
    return [
      h('.group', {}, h('.row', { style: 'justify-content:space-between;align-items:center;flex-wrap:nowrap' }, h('h2', { style: 'overflow-wrap:anywhere' }, p.name || t('photoLabel', { name: '' })), h('button.linkish', { type: 'button', onclick: () => { select(null); tab = 'photos'; buildPanel() } }, t('done'))),
        images.get(id)?.error && h('p.error', {}, errorText(images.get(id).error)),
        h(dpi < LOW_DPI ? 'p.warn' : 'p.note', { 'data-dpi': dpi }, t(dpi < LOW_DPI ? 'dpiLow' : 'dpi', { n: dpi })),
        dpi < LOW_DPI && p.src.immich && Math.max(p.w, p.h) < IMPORT && h('.row', {}, button(t('sharper'), () => sharpen(p), 'secondary', { disabled: isBusy(), id: 'sharper' })),
        field(t('size'), seg(t('size'), ['S', 'M', 'L'].map((x) => [x, x]), near, (v) => set({ size: SIZES[v] }, { panel: true }))),
        field(t('rotation'), h('input.trek-input', { type: 'number', min: -180, max: 180, value: p.rot, oninput: (e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ rot: Math.max(-180, Math.min(180, v)) }, { key: `rot:${id}` }) } })),
        field(t('order'), h('.row', {}, button(t('front'), () => move(last), 'secondary', { disabled: i === last }), button(t('forward'), () => move(i + 1), 'secondary', { disabled: i === last }), button(t('backward'), () => move(i - 1), 'secondary', { disabled: i === 0 }), button(t('back'), () => move(0), 'secondary', { disabled: i === 0 })), true)),
      h('.group', {}, field(t('shape'), choice(words('shapes'), p.shape, (v) => set({ shape: v }, { panel: true }), { name: 'shape', id: 'shape' })),
        p.shape === 'polaroid' ? field(t('caption'), h('input.trek-input', { value: p.caption, maxLength: 60, oninput: (e) => set({ caption: e.target.value }, { key: `cap:${id}` }) }))
          : [field(t('outline'), range(p.outline.width, 0, 16, .5, (v) => outline({ width: v }, 'ow'))), p.outline.width > 0 && field(t('color'), color(p.outline.color, (v) => outline({ color: v }, 'oc')))]),
      h('.group', {}, h('h2', {}, t('crop')),
        !['circle', 'square'].includes(p.shape) && field(t('ratio'), choice([['', t('own')], ['1', '1:1'], ['0.8', '4:5'], ['1.25', '5:4'], ['0.6666666666666666', '2:3'], ['1.5', '3:2'], ['1.7777777777777777', '16:9']], p.crop.ratio ? String(p.crop.ratio) : '', (v) => { crop({ ratio: v ? Number(v) : null }, 'ratio'); hist.seal(); buildPanel() })),
        field(t('zoom'), range(p.crop.zoom, 1, 4, .02, (v) => crop({ zoom: v }, 'cz'))),
        field(t('focusX'), range(p.crop.fx, 0, 1, .01, (v) => crop({ fx: v }, 'cx'))),
        field(t('focusY'), range(p.crop.fy, 0, 1, .01, (v) => crop({ fy: v }, 'cy')))),
      h('.group', {}, trip.steps.length > 0 && field(t('step'), choice([['', t('none')], ...stepOptions()], p.step ?? '', (v) => set({ step: v || null, ...(p.lat != null && { gps: false }) }, { panel: true }))),
        doc().gps && (p.lat != null ? check(t('gpsOwn'), p.gps !== false, (v) => set({ gps: v }), { id: 'gps-own' }) : h('p.note', { id: 'no-gps' }, t('noGps'))),
        check(t('link'), p.link, (v) => set({ link: v })),
        h('.row', {}, button(t(p.hidden ? 'show' : 'hide'), () => set({ hidden: !p.hidden }, { panel: true })), button(t('remove'), () => removePhoto(id), 'danger')),
        h('p.note', {}, t('keys'))),
    ]
  }
  function removePhoto(id) { sel = null; change({ ...doc(), photos: doc().photos.filter((p) => p.id !== id) }, { panel: true }); ui.pan.focus({ preventScroll: true }) }

  function pickerPanel() {
    const files = trip.files
    const add = button(t('add', { n: picker.size }), () => { const ids = picker; picker = null; addTripFiles(files.filter((f) => ids.has(f.id))) }, 'primary', { disabled: !picker.size })
    const box = (f) => check(f.name, picker.has(f.id), (v) => { if (v) picker.add(f.id); else picker.delete(f.id); add.disabled = !picker.size; add.textContent = t('add', { n: picker.size }) })
    return [h('.group', {}, h('h2', {}, t('fromTrip')),
      trip.filesError ? h('p.error', {}, t('filesError')) : !files.length ? h('p.note', {}, t('noFiles')) : [h('button.linkish', { type: 'button', style: 'justify-self:start', onclick: () => { picker = new Set(files.map((f) => f.id)); buildPanel() } }, t('all')), h('.files', {}, files.map(box))],
      h('.row', {}, files.length > 0 && add, button(t('cancel'), () => { picker = null; buildPanel() }, 'ghost')))]
  }

  // -- labels of the legs

  const legIcon = (name) => h('span.leg-icon', { 'aria-hidden': 'true' }, icon(TRANSPORTS[name]))
  /** All the icons, the one TREK suggests first. `by`: that one, for a single leg. */
  function iconChoice(value, onvalue, by) {
    if (free && value === 'auto') value = 'other' // without a trip nothing is known of the transports
    const one = (k, label, ...content) => h('label', { class: k === 'auto' ? 'auto' : '', title: label }, h('input', { type: 'radio', name: 'leg-icon', id: `leg-icon-${k}`, value: k, checked: k === value, 'aria-label': label, onchange: () => onvalue(k) }), h('span', {}, ...content))
    return h('.leg-icons', { role: 'radiogroup', 'aria-label': t('legs.icon') }, !free && one('auto', t('legs.auto'), by !== undefined && legIcon(by ?? 'other'), t('legs.auto')), words('legs.icons').map(([k, label]) => one(k, label, legIcon(k))))
  }
  const showChoice = (value, onvalue, label = t('legs.show')) => field(label, seg(label, words('legs.shows'), value, onvalue, 'leg-show'), true)
  const has = (show, what) => show === what || show === 'both'
  const isRecorded = () => doc().route.source === 'recorded'
  /** The legs one can edit: all of them, or those that a recorded route goes along, as only their labels can change. */
  const editable = (all = legs()) => (isRecorded() ? all.filter((l) => l.path) : all)
  /** What a leg has of its own, among what can be changed now. */
  const ownShown = (leg) => ownLooks(leg).filter((k) => !isRecorded() || ON_LINE.includes(k))
  const plainLeg = (leg) => Object.fromEntries(ownShown(leg).map((k) => [k, undefined]))
  const rebuilt = () => { hist.seal(); setTimeout(buildPanel) } // once the slider or the colour is let go
  const sample = ({ color, width, dash, line }) => { // what the line looks like, in small
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), w = Math.max(1.4, Math.min(6, width * .8))
    s.setAttribute('viewBox', '0 0 34 20'); s.setAttribute('aria-hidden', 'true')
    s.innerHTML = line === 'hidden' ? '<path d="M4 10h26" stroke="currentColor" opacity=".25" stroke-width="1.4" stroke-dasharray="1 4"/>' : `<path d="${line === 'curve' ? 'M4 14Q17 2 30 14' : 'M4 10h26'}" fill="none" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="${{ dashed: '6 5', dotted: `.01 ${w * 2}` }[dash] ?? ''}"/>`
    if (line !== 'hidden') s.firstChild.setAttribute('stroke', color)
    return s
  }
  const LOOK_NAMES = { line: 'line', color: 'color', width: 'thickness', dash: 'dash', show: 'legs.label', icon: 'legs.icon', text: 'legs.text', at: 'legs.at' }

  /** What all the legs have in common. */
  function allLegsGroup() {
    const r = doc().route, labels = r.legs, all = legs(), list = editable(all), set = (more, opt) => patch('route', more, opt), label = (more, opt) => patch('route', { legs: { ...doc().route.legs, ...more } }, opt)
    const any = list.some((l) => labelOf(labels, l).show !== 'none')
    return h('.group', { id: 'all-legs' }, h('h2', {}, t('legs.all')), !isRecorded() && all.length > 0 && h('p.note', {}, t('legs.allHint')),
      !isRecorded() && field(t('line'), seg(t('line'), words('lines'), r.line, (v) => set({ line: v }, { panel: true }), 'all-line')),
      field(t('color'), color(r.color, (v) => set({ color: v }, { key: 'rcolor' }), { id: 'all-color', onchange: rebuilt })),
      field(t('thickness'), range(r.width, 1, 14, .5, (v) => set({ width: v }, { key: 'rwidth' }), { id: 'all-width', onchange: rebuilt })),
      field(t('dash'), seg(t('dash'), words('dashes'), r.dash, (v) => set({ dash: v }, { panel: true }), 'all-dash')),
      list.length > 0 && [
        showChoice(labels.show, (v) => label({ show: v }, { panel: true })),
        has(labels.show, 'icon') && [iconChoice(labels.icon, (v) => label({ icon: v }, { panel: true })), labels.icon === 'auto' && !free && h('p.note', {}, t('legs.autoHint'))],
        has(labels.show, 'text') && field(t('legs.textFor'), legText(labels.text, (v) => label({ text: v }, { key: 'legtext' }))),
        any && field(t('legs.size'), range(labels.size, 8, 30, 1, (v) => label({ size: v }, { key: 'legsize' }), { id: 'leg-size' })),
      ])
  }
  /** The list that leads to each leg. */
  function legsGroup() {
    const { route } = doc(), all = legs(), list = editable(all)
    const about = (l) => {
      const x = labelOf(route.legs, l), own = ownShown(l)
      return [l.path && x.icon && t(`legs.icons.${x.icon}`), l.path && x.words, !l.path && t('lines.hidden'), own.length > 0 && t('legs.own', { l: own.map((k) => t(LOOK_NAMES[k]).toLowerCase()).join(', ') })].filter(Boolean).join(' · ') || t('legs.same')
    }
    return h('.group', { id: 'each-leg' }, h('h2', {}, t('legs.list')),
      !list.length ? h('p.note', {}, t('legs.noLegs')) : [
        h('p.note', {}, t(isRecorded() ? 'legs.recordedHint' : 'legs.hint')),
        h('ul.legs', {}, list.map((l) => h('li', {}, h('button', { type: 'button', 'data-leg': l.key, onclick: () => { select('leg', l.key); (ui.sheet ?? ui.panel).querySelector('#leg-done')?.focus() } }, sample(isRecorded() ? { ...route, line: 'straight' } : l), h('span', {}, h('b', {}, t('legs.name', namesOf(l))), h('small', {}, about(l))))))),
        list.some((l) => ownShown(l).length) && button(t('legs.allSame'), () => { hist.seal(); change({ ...doc(), route: isRecorded() ? list.reduce((r, l) => withLeg(r, l, plainLeg(l)), doc().route) : withSameLegs(doc().route) }, { panel: true }) }, 'secondary', { id: 'leg-same' }),
      ],
      all.length > list.length && h('p.note', {}, t('legs.missing', { n: all.length - list.length })))
  }
  const legText = (value, onvalue) => h('input.trek-input', { id: 'leg-text', value, maxLength: LABEL_TEXT, placeholder: t('legs.example'), oninput: (e) => onvalue(e.target.value), onchange: () => { hist.seal(); loadFonts(doc()).then(() => draw()); setTimeout(buildPanel) } })
  /** One leg, or nothing if none is selected. */
  function legPanel() {
    const list = sel?.type === 'leg' ? editable() : [], i = list.findIndex((l) => l.key === sel?.id), leg = list[i]
    if (!leg) return null
    const key = leg.key, x = labelOf(doc().route.legs, leg), set = (more, opt) => patchLeg(key, more, opt), go = (to) => { select('leg', list[to].key); document.getElementById(to > i ? 'leg-next' : 'leg-previous')?.focus() }
    const leave = () => { select(null); document.querySelector(`[data-leg="${key}"]`)?.focus() }
    const shownAt = ui.labels?.find((l) => l.key === key)?.at ?? .5, looks = ownShown(leg), all = shownSteps(doc(), trip, page(), doc().view), lineToo = !isRecorded()
    /** A setting, marked when it is this leg's own, with what puts it back. */
    const one = (k, el) => (leg.own[k] === undefined ? el : h('.own', {}, el, iconButton('undo', t('legs.likeOne', { x: t(LOOK_NAMES[k]).toLowerCase() }), () => { hist.seal(); set({ [k]: undefined }, { panel: true }); document.getElementById('leg-done')?.focus({ preventScroll: true }) }, { id: `leg-undo-${k}` })))
    const nameOf = (s) => `${s.n}. ${s.name}`
    return [h('.group', { id: 'leg', onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); leave() } } },
      h('.row', { style: 'justify-content:space-between;align-items:center;flex-wrap:nowrap' }, h('h2', { style: 'overflow-wrap:anywhere' }, t('legs.name', namesOf(leg))), h('button.linkish', { type: 'button', id: 'leg-done', onclick: leave }, t('legs.back'))),
      h('p.note', { id: 'leg-state' }, looks.length ? t('legs.ownHint') : t('legs.sameHint')),
      lineToo ? [
        field(t('legs.from'), choice([['', t('legs.before', { s: leg.before.name })], ...all.filter((s) => s.key !== key).map((s) => [s.key, nameOf(s)])], leg.lost ? '' : leg.own.from ?? '', (v) => { hist.seal(); set({ from: v || undefined }, { panel: true }) }, { id: 'leg-from' })),
        leg.lost && h('p.note', { id: 'leg-lost' }, t('legs.lost')),
        one('line', field(t('line'), seg(t('line'), words('lines'), leg.line, (v) => set({ line: v }, { panel: true }), 'leg-line'))),
        leg.line !== 'hidden' && [
          one('color', field(t('color'), color(leg.color, (v) => set({ color: v }, { key: `legcolor:${key}` }), { id: 'leg-color', onchange: rebuilt }))),
          one('width', field(t('thickness'), range(leg.width, 1, 14, .5, (v) => set({ width: v }, { key: `legwidth:${key}` }), { id: 'leg-width', onchange: rebuilt }))),
          one('dash', field(t('dash'), seg(t('dash'), words('dashes'), leg.dash, (v) => set({ dash: v }, { panel: true }), 'leg-dash')))],
      ] : h('p.note', { id: 'leg-recorded' }, t('legs.recorded')),
      !leg.path ? h('p.note', {}, t('legs.noLabel')) : [
        one('show', showChoice(x.show, (v) => set({ show: v }, { panel: true }), t('legs.showOne'))),
        has(x.show, 'icon') && [one('icon', iconChoice(x.chosen, (v) => set({ icon: v }, { panel: true }), leg.by)), !free && h('p.note', { id: 'leg-known' }, leg.by ? t('legs.known', { x: t(`legs.icons.${leg.by}`).toLowerCase() }) : t('legs.unknown'))],
        has(x.show, 'text') && one('text', field(t('legs.text'), legText(x.text, (v) => set({ text: v }, { key: `legtext:${key}` })))),
        x.show !== 'none' && [one('at', field(t('legs.at'), range(shownAt, 0, 1, .01, (v) => set({ at: v }, { key: `legat:${key}` }), { id: 'leg-at', onchange: rebuilt }))), h('p.note', {}, t('legs.keys'))]],
      looks.length > 0 && [h('.row', {}, button(t('legs.like'), () => { hist.seal(); set(plainLeg(leg), { panel: true }); document.getElementById('leg-done')?.focus() }, 'secondary', { id: 'leg-like' })), lineToo && leg.own.from && h('p.note', {}, t('legs.likeHint'))],
      list.length > 1 && h('.row', {}, button(t('legs.previous'), () => go(i - 1), 'secondary', { id: 'leg-previous', disabled: !i }), button(t('legs.next'), () => go(i + 1), 'secondary', { id: 'leg-next', disabled: i === list.length - 1 })))]
  }

  function routePanel() {
    const d = doc(), r = d.route, set = (more, opt) => patch('route', more, opt)
    return [
      free && [aboutGroup(), addGroup(), stepsGroup()],
      h('.group', {}, h('h2', {}, t('source')), seg(t('source'), [['plan', t('planned')], ['recorded', t('recorded')]], r.source, (v) => set({ source: v }, { panel: true })),
        isRecorded() && [
          r.recorded ? h('p.note', {}, t('recordedFrom', { s: t(`sources.${r.recorded.from}`) }), ' ', h('button.linkish', { type: 'button', onclick: () => { recorded = null; set({ recorded: null }, { panel: true }) } }, t('removeRecorded'))) : h('p.note', {}, t('noRecorded')),
          h('.row', {}, trip.dawarich && button(t('getDawarich'), () => withPeriodAsked(() => getRecorded('dawarich')), 'secondary', { disabled: isBusy(), id: 'dawarich' }), trip.gpx > 0 && button(t('getTrip', { n: trip.gpx }), () => getRecorded('trip'), 'secondary', { disabled: isBusy() }), fileButton(t('getGpx'), '.gpx,application/gpx+xml', false, ([f]) => getRecorded('gpx', f))),
          !trip.dawarich && h('p.note', {}, t('dawarichSetup')), h('p.note', {}, t('recordedHint')),
          check(t('flights'), r.flights, (v) => set({ flights: v })),
        ]),
      allLegsGroup(),
      legsGroup(),
      h('.group', {}, field(t('markers'), seg(t('markers'), words('markerKinds'), r.marker, (v) => set({ marker: v }))),
        field(t('markerColor'), color(r.markerColor, (v) => set({ markerColor: v }, { key: 'mcolor' }))),
        check(t('names'), r.names, (v) => set({ names: v })),
        field(t('nameSize'), range(r.nameSize, 9, 34, 1, (v) => set({ nameSize: v }, { key: 'nsize' }))),
        field(t('nameFont'), fontChoice(r.font, (v) => set({ font: v })))),
      !free && stepsGroup(),
    ]
  }
  function stepsGroup() {
    const d = doc(), setStep = (key, more, opt) => change({ ...doc(), steps: { ...doc().steps, [key]: { ...doc().steps[key], ...more } } }, opt)
    const last = trip.steps.length - 1
    if (!trip.steps.length) return free && h('.group', {}, h('h2', {}, t('steps')), h('p.note', {}, t('free.noSteps')))
    const order = (s, i) => { const name = { s: own(s).name ?? s.name }; return h('.order', {}, iconButton('up', t('free.up', name), () => moveStep(s.key, -1), { id: `up-${s.key}`, disabled: !i }), iconButton('down', t('free.down', name), () => moveStep(s.key, 1), { id: `down-${s.key}`, disabled: i === last }), iconButton('remove', t('free.drop', name), () => dropStep(s.key), { id: `drop-${s.key}` })) }
    const own = (s) => d.steps[s.key] ?? {}
    return h('.group', {}, h('h2', {}, t('steps')), h('ol.steps', { class: free ? 'steps free' : 'steps' }, trip.steps.map((s, i) => {
        const own = d.steps[s.key] ?? {}, on = isShown(s)
        return h('li', { class: on ? '' : 'off', 'data-step': s.key }, h('.head', {}, h('input', { type: 'checkbox', checked: on, 'aria-label': t('showStep', { s: own.name ?? s.name }), onchange: (e) => setStep(s.key, { hidden: !e.target.checked }, { panel: true }) }),
          h('input.trek-input', { value: own.name ?? s.name, maxLength: 80, 'aria-label': t('stepName', { n: i + 1 }), oninput: (e) => setStep(s.key, { name: e.target.value }, { key: `sname:${s.key}` }) }), free && order(s, i)),
        on && h('.more', {}, h('input.trek-input', { value: own.caption ?? '', maxLength: 80, placeholder: t('stepCaption'), 'aria-label': `${t('stepCaption')}: ${own.name ?? s.name}`, oninput: (e) => setStep(s.key, { caption: e.target.value }, { key: `scap:${s.key}` }) }),
          !free && h('span.note', {}, s.planned ? [t('day', { n: s.day }), s.date && shortDate(s.date)].filter(Boolean).join(', ') : t('notPlanned'))))
      })))
  }

  // -- a poster without a trip: its name, its dates, its steps

  function aboutGroup() {
    const { name, start, end } = doc().free
    const setName = (v) => { const d = doc(), { title } = d.texts; change({ ...d, free: { ...d.free, name: v }, texts: { ...d.texts, title: title.text === d.free.name ? { ...title, text: v } : title } }, { key: 'freename' }) }
    const dates = (more) => { hist.seal(); setPeriod({ start: doc().free.start, end: doc().free.end, ...more }) }
    const date = (id, value, onvalue) => h('input.trek-input', { type: 'date', id, value: value ?? '', onchange: (e) => onvalue(e.target.value || null) })
    return h('.group', { id: 'free-about' }, h('h2', {}, t('free.about')),
      field(t('free.name'), h('input.trek-input', { id: 'free-name', value: name, maxLength: 200, oninput: (e) => setName(e.target.value), onchange: () => hist.seal() })),
      // One date after the other: the other end follows rather than being refused.
      h('.two', {}, field(t('free.from'), date('free-from', start, (v) => dates({ start: v, ...(!v ? { end: null } : doc().free.end && doc().free.end < v && { end: v }) })), true), field(t('free.to'), date('free-to', end, (v) => dates({ end: v, ...(v && (!doc().free.start || doc().free.start > v) && { start: v }) })), true)),
      h('p.note', {}, t('free.datesHint')))
  }
  function setPeriod(dates) { change(withPeriod(doc(), dates, dateRange(dates.start, dates.end ?? dates.start)), { panel: true }) }
  /** Immich and Dawarich are searched by dates: without them, asks first. */
  function withPeriodAsked(go) {
    if (!free || doc().free.start) return go()
    const period = periodBoxes({}, true)
    askFor(t('free.needDates'), t('free.ok'), [h('p.note', {}, t('free.needDatesHint')), period.boxes], async () => { const dates = period.read(); hist.seal(); setPeriod(dates); setTimeout(go) })
  }
  function addGroup() {
    return h('.group', { id: 'free-add' }, h('h2', {}, t('free.add')), placeSearch(addStep, 'free.addThis', true),
      button(t(picking ? 'free.clickStop' : 'free.click'), () => setPicking(!picking), 'secondary', { id: 'pick', 'aria-pressed': String(picking) }), picking && h('p.note', {}, t('free.clickOn')))
  }
  /** `pick` receives the place chosen; `both`: each result can also only move the map. */
  function placeSearch(pick, label, both) {
    const go = async () => {
      const q = hunt.q.trim(), at = readPosition(q), mine = hunt = { q: hunt.q, list: null, error: '', busy: !at }
      if (at) { hunt.list = [{ ...at, label: q, name: '', where: '' }]; return buildPanel() }
      buildPanel()
      try { mine.list = (await call(`/places?q=${encodeURIComponent(q)}&lang=${language()}`)).places } catch (e) { mine.error = errorText(e); if (!(e instanceof ApiError)) console.error(e) }
      mine.busy = false
      if (mine === hunt) buildPanel()
    }
    const input = h('input.trek-input', { id: 'place-q', type: 'search', value: hunt.q, maxLength: 100, placeholder: t('free.find'), 'aria-label': t('free.find'), oninput: (e) => { hunt.q = e.target.value }, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!hunt.busy) go() } } })
    const { list, error, busy: waiting } = hunt
    return [h('.find', {}, input, button(t('free.search'), go, 'secondary', { id: 'place-go', disabled: waiting })),
      h('div', { role: 'status' }, waiting ? h('p.note', {}, t('free.searching')) : error ? h('p.error', {}, error) : list && !list.length && h('p.note', {}, t('free.none'))),
      list?.length > 0 && h('ul.found', {}, list.map((x) => h('li', {}, h('button', { type: 'button', 'aria-label': [t(label, { n: x.label ?? x.name }), x.where].filter(Boolean).join(', '), onclick: () => pick(x) }, h('b', {}, x.label ?? x.name), h('small', {}, x.where)), both && iconButton('fit', t('free.center', { n: x.label ?? x.name }), () => goTo(x))))),
      h('p.note', {}, t('free.credit'))]
  }
  /** Moves the map to a place: all of a country, or a town and what is around it. */
  function goTo({ lat, lng, extent }) {
    const p = page(), ends = extent ? [{ lat: extent[1], lng: extent[0] }, { lat: extent[3], lng: extent[2] }] : [{ lat, lng }]
    hist.seal()
    change(withView(doc(), trip, fitView(unwrap(ends, null), p, shapeOf(doc(), p)?.core ?? areas(doc(), p).free, .8)), { map: true })
    hist.seal()
  }
  function addStep({ name, lat, lng }, still) {
    const n = doc().free.steps.length + 1
    if (n > MAX_STEPS) return tell(t('free.tooMany', { n: MAX_STEPS }))
    const round = (v) => Math.round(v * 1e5) / 1e5
    name = String(name || t('free.stepName', { n })).slice(0, 80)
    if (still !== true) hunt = { q: '', list: null, error: '', busy: false }
    hist.seal()
    change(withStep(doc(), { key: `f${uid()}`, name, lat: round(lat), lng: round(lng) }, { recorded, still: still === true }), { map: true, panel: true })
    hist.seal()
    tell(t('free.added', { i: n }))
    loadFonts(doc()).then(() => draw()) // letters the poster did not have yet
    if (still !== true) document.getElementById('place-q')?.focus() // ready for the next one
  }
  /** The middle of the map one sees, where the cross is. */
  function mapMiddle() { const p = page(), r = shapeOf(doc(), p)?.box ?? areas(doc(), p).free; return { x: r.x + r.w / 2, y: r.y + r.h / 2 } }
  function addHere(q) {
    const p = page(), v = doc().view
    addStep({ name: nameAt(q, p, v, tiles, mapLanguage()), ...unproject({ x: v.x + (q.x - p.W / 2) * v.s, y: v.y + (q.y - p.H / 2) * v.s }) }, true)
  }
  function setPicking(on) {
    picking = on
    if (on) select(null)
    ui.desk.classList.toggle('picking', on)
    buildPanel()
    if (on) { ui.pan.focus({ preventScroll: true }); if (isPhone()) tell(t('free.clickOn')) } else document.getElementById('pick')?.focus({ preventScroll: true })
  }
  function moveStep(key, by) {
    change(withStepMoved(doc(), key, by), { panel: true })
    hist.seal()
    const same = document.getElementById(`${by < 0 ? 'up' : 'down'}-${key}`)
    ;(same?.disabled ? document.getElementById(`${by < 0 ? 'down' : 'up'}-${key}`) : same)?.focus()
  }
  function dropStep(key) {
    const i = trip.steps.findIndex((s) => s.key === key)
    change(withoutStep(doc(), key), { panel: true })
    hist.seal()
    const next = trip.steps[Math.min(i, trip.steps.length - 1)]
    document.getElementById(next ? `drop-${next.key}` : 'place-q')?.focus()
  }
  async function removeThis() {
    stopAdding()
    resetting = true
    clearTimeout(saveTimer)
    try { await saving } catch { /* it goes anyway */ }
    if (!(await removeFree(tripId, trip.trip.title || t('free.title')))) { resetting = false; if (doc() !== lastSaved) save(); return }
    closed = 'lost'
    showTrips()
  }
  const patchText = (id, more, opt) => change({ ...doc(), texts: { ...doc().texts, [id]: { ...doc().texts[id], ...more } } }, opt)

  function fileButton(label, accept, multiple, onfiles, kind = 'secondary') {
    const input = h('input', { type: 'file', accept, multiple, hidden: true, onchange: () => { const f = [...input.files]; input.value = ''; if (f.length) onfiles(f) } })
    return h('span', {}, input, button(label, () => input.click(), kind, { disabled: isBusy() }))
  }

  // -- photos

  const fetchFile = async (id) => { const f = await call(`/file?trip=${tripId}&file=${id}`); return fromBase64(f.data, f.type) }

  /**
   * Adds photos, a few at a time; each shows on the poster as soon as it is there. `prepare` gives { blob, bitmap, w, h,
   * src, name } and tells how far it is. All of it is one step to undo, whatever the user does meanwhile.
   */
  async function addMany(list, prepare, remark = () => null) {
    if (!list.length) return
    if (isBusy()) return job && tell(t('stillAdding'))
    const room = Math.max(0, MAX_PHOTOS - doc().photos.length), over = list.length > room && t('tooMany', { n: MAX_PHOTOS })
    if (over) { list = list.slice(0, room); if (!room) return tell(over) }
    const stop = new AbortController(), { signal } = stop
    const mine = job = { total: list.length, done: 0, failed: 0, share: list.map(() => 0), stop, was: null, ours: null, ids: new Set(), assets: [] }
    const bad = new Map(), added = [], order = new Map()
    let crowded = 0
    note = null; showStatus(); buildPanel(); showJob()

    await each(list, {
      signal,
      hopeless: (e) => HOPELESS.test(e.code),
      async work(item, i) {
        const progress = (x) => { if (job === mine) { mine.share[i] = x; showJob() } }
        const got = await prepare(item, progress, { signal, begun: (asset) => mine.assets.push(asset) })
        signal.throwIfAborted()
        const { src, name, blob, bitmap, w, h: hgt, places, meta = {} } = got, id = uid()
        images.set(id, { blob, preview: bitmap })
        const p = newPhoto(id, src, { ...framed(doc().frame), name, w, h: hgt, taken: meta.taken ?? null, lat: meta.lat ?? null, lng: meta.lng ?? null, step: stepFor({ ...meta, places }, trip, chosenStep, isShown) })
        added.push(p); order.set(id, i); mine.ids.add(id)
        added.sort((a, b) => order.get(a.id) - order.get(b.id))
        const one = placePhotos(doc(), trip, [p], recorded, list.length - mine.done - mine.failed - 1), placed = one.doc.photos.at(-1)
        crowded += one.crowded
        const untouched = !mine.was || doc() === mine.ours
        if (!mine.was) { hist.seal(); mine.was = doc(); hist.set(settled(one.doc, trip)) } else {
          hist.amend(mine.was, (d) => { // in the order they were chosen
            const at = d.photos.findIndex((x) => order.get(x.id) > i)
            return { ...d, photos: at < 0 ? [...d.photos, placed] : [...d.photos.slice(0, at), placed, ...d.photos.slice(at)] }
          })
        }
        hist.seal()
        mine.ours = untouched ? doc() : null
        mine.done++; mine.share[i] = 1
        after()
        const shown = ui.list
        if (shown?.isConnected) { const top = ui.panel.scrollTop; ui.list = photoList(); shown.replaceWith(ui.list); ui.panel.scrollTop = top }
        showJob()
      },
      failed(item, e, i) {
        const why = errorText(e).replace(/\.$/, '')
        bad.set(why, [...bad.get(why) ?? [], item.name])
        if (!(e instanceof ApiError)) console.error(e)
        mine.failed++; mine.share[i] = 1; showJob()
      },
    })
    if (signal.aborted) return forget(mine)

    // Together they find better places than one after the other, unless the user has changed something since.
    if (added.length > 1 && doc() === mine.ours && !hist.future.length && hist.past.at(-1) === mine.was) {
      const all = placePhotos({ ...doc(), photos: doc().photos.filter((p) => !mine.ids.has(p.id)) }, trip, added, recorded)
      hist.amend(mine.was, () => all.doc); hist.seal()
      crowded = all.crowded
      after()
    }
    endJob()
    if (added.length) say(t('added', { n: added.length }))
    const names = (l) => [...l.slice(0, 3), l.length > 3 && t('andMore', { n: l.length - 3 })].filter(Boolean).join(', ')
    const said = [over, mine.failed && t('badPhotos', { n: mine.failed, l: [...bad].map(([why, l]) => `${names(l)} (${why})`).join(language() === 'fr' ? ' ; ' : '; ') }), offMap(added), crowded && t('crowded', { n: crowded }), remark()].filter(Boolean)
    if (said.length) tell(said.join(' '), mine.failed > 0)
  }
  function endJob() {
    const held = ui.job?.contains(document.activeElement)
    job = null
    buildPanel(); showJob(); showStatus()
    if (held) (ui.panel ?? ui.desk).focus?.({ preventScroll: true })
  }
  /** Takes back the whole addition: the photos already shown, those on their way, and what the server holds of them. */
  function stopAdding() {
    const mine = job
    if (!mine) return
    mine.stop.abort()
    if (mine.was) {
      hist.amend(mine.was, (d) => ({ ...d, photos: d.photos.filter((p) => !mine.ids.has(p.id)) }))
      hist.drop(mine.was)
    }
    endJob()
    after({ map: true, panel: true })
    tell(t('addStopped'))
  }
  /** Deletes from the server what a stopped addition had sent and no poster shows. */
  async function forget({ assets }) {
    const used = new Set(doc().photos.map((p) => p.src.asset)), ids = assets.filter((x) => !used.has(x)) // leaving the editor keeps those already shown
    for (const id of images.keys()) if (!doc().photos.some((p) => p.id === id) && !hist.past.concat(hist.future).some((d) => d.photos.some((p) => p.id === id))) images.delete(id)
    if (!ids.length) return
    try {
      await saving
      if (!closed && !resetting && doc() !== lastSaved) await save() // the saved poster may still name them
      await call('/asset/delete', { trip: tripId, ids })
    } catch { /* the server drops what no poster uses after a day */ }
  }
  /** Sends a picture made by `shrink` to the server. `from`: how much of the work was done before. */
  const keep = async (name, pic, from, progress, how) => sendAsset(tripId, 'photo', name, await toBase64(pic.blob), (x) => progress(from + x * (1 - from)), how)
  const addTripFiles = (files) => addMany(files, async (f, progress) => {
    const blob = await fetchFile(f.id)
    progress(.7)
    return { blob, ...await preview(blob, PREVIEW), src: { file: f.id }, name: f.name, places: f.places, meta: readExif(await blob.slice(0, 256 * 1024).arrayBuffer()) }
  })
  function addFiles(files) {
    const gpx = files.find((f) => /\.gpx$/i.test(f.name))
    if (gpx) { tab = 'route'; return getRecorded('gpx', gpx) }
    return addMany(files, async (f, progress, how) => {
      if (f.type && !f.type.startsWith('image/')) throw new ApiError('notPicture')
      const meta = readExif(await f.slice(0, 256 * 1024).arrayBuffer()), pic = await shrink(f, IMPORT, PREVIEW)
      how.signal.throwIfAborted(); progress(.3)
      return { ...pic, meta, src: { asset: await keep(f.name, pic, .3, progress, how) }, name: f.name.replace(/\.[^.]+$/, '') }
    })
  }
  // -- Immich: the picture is copied into the poster, which then no longer needs Immich

  async function immichPicture(id, large, how) {
    const got = await fromImmich(() => call(`/immich/image?id=${id}${large ? '&large=1' : ''}`, undefined, how))
    try { return { ...await shrink(fromBase64(got.data, got.type), IMPORT, PREVIEW), reduced: large && got.kind === 'preview' } } catch (e) {
      if (!large || got.kind === 'preview') throw e
      return { ...await immichPicture(id, false, how), reduced: true } // a format this browser does not read
    }
  }
  function openImmich() {
    immichDialog({ trip: trip.trip, used: new Set(doc().photos.map((p) => p.src.immich).filter(Boolean)), room: MAX_PHOTOS - doc().photos.length, onadd: addFromImmich })
  }
  async function addFromImmich(photos) {
    // On A4 even a large photo prints well from Immich's preview, 1440 pixels on its short side unless its owner changed that.
    const p = page(), large = Math.min(p.pxW, p.pxH) * .45 > 1440
    let reduced = 0
    await addMany(photos, async (x, progress, how) => {
      const pic = await immichPicture(x.id, large, how)
      how.signal.throwIfAborted(); progress(.6)
      if (pic.reduced) reduced++
      return { ...pic, meta: x, src: { asset: await keep(x.name, pic, .6, progress, how), immich: x.id }, name: x.name.replace(/\.[^.]+$/, '') }
    }, () => reduced && t('immich.reduced', { n: reduced }))
  }
  async function sharpen(p) {
    if (isBusy()) return
    busy = t('immich.fetching'); showStatus(); buildPanel()
    try {
      const { blob, bitmap, w, h: hgt } = await immichPicture(p.src.immich, true)
      if (Math.max(w, hgt) <= Math.max(p.w, p.h)) tell(t('immich.noLarger'))
      else {
        const asset = await sendAsset(tripId, 'photo', p.name, await toBase64(blob))
        if (closed) return
        images.set(p.id, { blob, preview: bitmap })
        patchPhoto(p.id, { w, h: hgt, src: { ...p.src, asset } })
      }
    } catch (e) { tell(errorText(e)); if (!(e instanceof ApiError)) console.error(e) }
    busy = null; showStatus(); buildPanel()
  }
  function setGps(on) {
    hist.seal()
    const { doc: next, crowded } = withGps(doc(), trip, on, recorded)
    change(next, { panel: true })
    hist.seal()
    const said = [on && offMap(next.photos), crowded && t('crowded', { n: crowded })].filter(Boolean)
    if (said.length) tell(said.join(' '))
  }
  /** Says how many of these photos were taken outside the framed map. */
  function offMap(list) {
    const n = list.filter((p) => !p.hidden && doc().gps && p.gps !== false && p.lat != null && !photoSpot(doc(), p, page(), doc().view)).length
    return n ? t(free && !trip.steps.length ? 'free.offMap' : 'offMap', { n }) : null
  }
  function arrange() {
    const list = doc().photos.filter((p) => !p.hidden)
    const { doc: next, crowded } = placePhotos(doc(), trip, list, recorded)
    change(next, { panel: true })
    if (crowded) tell(t('crowded', { n: crowded }))
  }

  async function load() {
    const queue = doc().photos.filter((p) => !images.has(p.id))
    const r = doc().route.recorded
    if (r) try { recorded = JSON.parse((await call(`/asset?id=${r.asset}`)).data); draw() } catch (e) { tell(errorText(e)) }
    if (queue.length) { opening = { n: 0, of: queue.length }; showStatus() }
    await Promise.all([0, 1, 2].map(async () => {
      for (let p; (p = queue.shift()) && !closed;) {
        try {
          const blob = p.src.file ? await fetchFile(p.src.file) : fromBase64((await call(`/asset?id=${p.src.asset}`)).data, 'image/jpeg')
          images.set(p.id, { blob, preview: (await preview(blob, PREVIEW)).bitmap })
        } catch (e) { images.set(p.id, { error: e }); tell(t('photoGone', { n: p.name })) }
        opening.n++; showStatus()
        draw()
      }
    }))
    opening = null; showStatus()
    if (!closed && tab === 'photos' && !picker) buildPanel()
    root.dataset.photos = 'ready'
  }

  // -- recorded route

  async function getRecorded(from, file) {
    if (isBusy()) return job && tell(t('stillAdding'))
    busy = t('reading'); showStatus(); buildPanel()
    try {
      let lines, truncated = false
      if (from === 'gpx') {
        const g = readGpx(await file.text(), { from: trip.trip.start, to: trip.trip.end ?? trip.trip.start })
        if (g.error) throw new ApiError(g.error)
        lines = normaliseTrack(g.runs)
      } else {
        if (free && doc() !== lastSaved) await save() // the server looks between the dates of the saved poster
        ;({ lines, truncated } = await call(`/recorded?trip=${tripId}&source=${from}`))
      }
      if (!lines.length) throw new ApiError('nothing')
      const asset = await sendAsset(tripId, 'track', from, JSON.stringify(lines))
      if (closed) return
      recorded = lines
      patch('route', { source: 'recorded', recorded: { asset, from } })
      if (truncated) tell(t('truncated'))
    } catch (e) { tell(errorText(e)); if (!(e instanceof ApiError)) console.error(e) }
    busy = null; showStatus(); buildPanel()
  }

  async function startOver() {
    if (!(await trek.confirm({ title: t('startOver'), message: t('startOverAsk'), confirmLabel: t('startOver'), cancelLabel: t('cancel'), danger: true }))) return
    stopAdding()
    resetting = true
    clearTimeout(saveTimer)
    try { await saving; await call('/poster/reset', { trip: tripId }) } catch (e) { resetting = false; return tell(errorText(e)) }
    closed = 'lost'
    openTrip(tripId)
  }

  // -- export

  function exportDialog() {
    const d = doc(), p = page(), low = d.photos.filter((x) => !x.hidden && photoDpi(x, p) < LOW_DPI)
    let kind = 'pdf', url = null, stop = false
    const body = h('.stack')
    const dlg = h('dialog', { 'aria-labelledby': 'export-title', onclose: () => { stop = true; if (url) URL.revokeObjectURL(url); dlg.remove() } }, h('h2', { id: 'export-title' }, t('exportTitle')), body)
    const close = button(t('close'), () => dlg.close(), 'ghost')
    const ask = (error) => {
      const missing = d.photos.some((x) => !x.hidden && !images.get(x.id)?.blob)
      const stopper = missing ? t('missing') : mapState !== 'ok' ? t('mapMissing') : null
      body.replaceChildren(...[
        seg(t('exportTitle'), [['pdf', t('pdf')], ['png', t('png')]], kind, (v) => { kind = v }),
        h('p.note', {}, t('willBe', { f: FORMATS[d.format].label, o: t(`orients.${d.orient}`).toLowerCase(), w: p.pxW, h: p.pxH, dpi: p.dpi })),
        low.length > 0 && h('p.warn', {}, t('lowPhotos', { n: low.length, l: low.map((x) => x.name).join(', ') })),
        (stopper || error) && h('p.error', { role: 'alert' }, error ?? stopper),
        h('.end', {}, close, button(t('make'), run, 'primary', { disabled: !!stopper, id: 'make' })),
      ].filter(Boolean))
    }
    async function run() {
      const line = h('p', { role: 'status' }, t('making')), bar = h('progress', { max: 1, value: .02 })
      body.replaceChildren(line, bar)
      const step = async (text, value) => { line.textContent = text; bar.value = value; await new Promise((r) => setTimeout(r, 30)); if (stop) throw null }
      const t0 = performance.now()
      try {
        await step(t('making'), .05)
        const { canvas, dpi } = await render(d, p, (x) => step(t('making'), .05 + x * .4))
        await step(t('encoding'), .5)
        const type = kind === 'pdf' ? 'image/jpeg' : 'image/png'
        const blob = await new Promise((r) => canvas.toBlob(r, type, .93))
        const size = { pxW: canvas.width, pxH: canvas.height }
        canvas.width = canvas.height = 0
        if (!blob) throw new ApiError('noCanvas')
        const less = dpi < p.dpi && h('p.warn', {}, t('smaller', { dpi }))
        const bytes = new Uint8Array(await blob.arrayBuffer())
        if (kind === 'png') {
          const file = new Blob(pngWithDpi(bytes, dpi), { type })
          url = URL.createObjectURL(file)
          body.replaceChildren(...[h('p', { role: 'status' }, t('pngReady', { s: (file.size / 1e6).toLocaleString(language(), { maximumFractionDigits: 1 }) })), less, h('img', { src: url, alt: t('pngAlt'), id: 'png' }), h('.end', {}, close)].filter(Boolean))
        } else {
          const pdf = buildPdf(bytes, { ...size, mmW: p.mmW, mmH: p.mmH, title: d.texts.title.text || trip.trip.title || 'Trip Poster' })
          await step(t('sending'), .6)
          const id = await sendExport(tripId, pdf, (x) => { bar.value = .6 + x * .4; if (stop) throw null })
          const link = `${host.hostOrigin}${IN_TREK ? '/api/plugins/trip-poster' : '/api'}/export/trip-poster-${d.format}.pdf?id=${id}`
          const get = button(t('download'), () => trek.openExternal(link), 'primary', { id: 'download', 'data-link': link, 'data-ms': Math.round(performance.now() - t0) })
          body.replaceChildren(...[h('p', { role: 'status' }, t('ready')), less, h('p.note', {}, t('downloadHint')), h('.end', {}, close, get)].filter(Boolean))
          get.focus()
        }
      } catch (e) {
        if (stop) return
        if (!(e instanceof ApiError)) console.error(e)
        ask(errorText(e))
      }
    }
    ask()
    document.body.append(dlg)
    dlg.showModal()
  }

  /** The whole poster at print size, drawn again from the map data, the texts and the full photos. */
  async function render(d, p, progress) {
    let dpi = p.dpi, canvas, c
    for (; ; dpi = Math.max(200, dpi - 50)) {
      const w = Math.round(p.mmW / 25.4 * dpi), hgt = Math.round(p.mmH / 25.4 * dpi)
      canvas = h('canvas', { width: w, height: hgt })
      c = canvas.getContext('2d')
      // A canvas over the browser's limit stays blank without an error: test its far corner.
      if (c) { c.fillStyle = '#123456'; c.fillRect(w - 1, hgt - 1, 1, 1); if (c.getImageData(w - 1, hgt - 1, 1, 1).data[2] === 0x56) break }
      canvas.width = canvas.height = 0
      if (dpi <= 200) throw new ApiError('noCanvas')
    }
    c.scale(canvas.width / p.W, canvas.height / p.H)
    const s = { ...scene(), doc: d, page: p, view: d.view }
    await loadFonts(d)
    drawMap(c, d, p, d.view, tiles)
    drawUnder(c, s)
    const at = anchors(d, p, d.view, shownSteps(d, trip, p, d.view)), list = d.photos.filter((x) => !x.hidden)
    for (const x of list) drawLink(c, d, x, at(x))
    for (const [i, x] of list.entries()) {
      const full = await createImageBitmap(images.get(x.id).blob)
      drawPhoto(c, x, full)
      full.close()
      await progress((i + 1) / list.length)
    }
    drawOver(c, s)
    return { canvas, dpi }
  }
  function loadFonts(d) {
    const all = Object.values(d.texts).map((x) => x.text + x.text.toUpperCase()).join('') + trip.steps.map((s) => s.name + (d.steps[s.key]?.name ?? '') + (d.steps[s.key]?.caption ?? '')).join('') + d.photos.map((x) => x.caption).join('') + d.route.legs.text + Object.values(d.route.legs.own).map((x) => x.text ?? '').join('') + '0123456789°/,.–NSEWO' + 'aé'
    return Promise.all(Object.keys(FONTS).flatMap((f) => [document.fonts.load(fontOf(f, 20), all), document.fonts.load(fontOf(f, 20, true), all)])).catch(() => {})
  }
  loadFonts(hist.doc).then(() => draw())

  return {
    build, load,
    close() {
      job?.stop.abort() // what is on the poster stays
      flush()
      closed ||= true
      clearTimeout(mapTimer); cancelAnimationFrame(frame); watch.disconnect()
      document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', flush)
      document.querySelector('dialog[open]')?.close()
      delete root.dataset.photos
    },
    // Read by the browser tests.
    peek: () => ({ labels: ui.labels ?? [], legs: legs(), doc: doc(), rev, state, page: page(), mapState, recorded }),
  }
}
globalThis.__poster = () => ed?.peek()

/** A small drawing of a frame, on a tile the colour of a map so that a white outline shows. */
function framePreview(shape, outline) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 52 44'); s.setAttribute('aria-hidden', 'true')
  const [w, hgt, r] = { rect: [36, 25, 0], square: [27, 27, 0], rounded: [36, 25, 6], circle: [28, 28, 14], polaroid: [27, 20, 0] }[shape]
  const x = 26 - w / 2, y = (shape === 'polaroid' ? 19 : 22) - hgt / 2, g = shape === 'polaroid' ? 0 : outline.width * .36, id = `frame-clip-${shape}`
  const box = (more, attrs) => `<rect x="${x - more}" y="${y - more}" width="${w + 2 * more}" height="${hgt + 2 * more}" rx="${r && r + more}" ${attrs}/>`
  s.innerHTML = `<clipPath id="${id}">${box(0, '')}</clipPath>${shape === 'polaroid' ? '<rect x="10" y="6" width="32" height="34" fill="#fff" stroke="rgba(0,0,0,.25)" stroke-width=".6"/>' : g ? box(g, `data-outline="" stroke="rgba(0,0,0,.18)" stroke-width=".6"`) : ''}<g clip-path="url(#${id})"><path fill="#7fa9c9" d="M0 0h52v44H0z"/><circle cx="33" cy="16" r="3" fill="#ffe9a8"/><path fill="#4d7358" d="M4 36 20 17l9 11 5-5 14 15v6H4z"/></g>`
  s.querySelector('[data-outline]')?.setAttribute('fill', outline.color)
  return s
}
/** A theme in small, all in its own colours: water, park, roads by class, route, and the title on the fade. */
function themeSwatch(name) {
  const c = STYLES[name], r = c.classes, s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 96 64'); s.setAttribute('aria-hidden', 'true')
  const road = (color, width, d) => `<path d="${d}" stroke="${color}" stroke-width="${width}"/>`
  s.innerHTML = `<defs><linearGradient id="fade-${name}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c.band}" stop-opacity="0"/><stop offset=".6" stop-color="${c.band}"/></linearGradient></defs>
    <rect width="96" height="64" fill="${c.land}"/><path d="M62 0h34v52c-12-4-10-16-20-22S60 12 62 0z" fill="${c.water}"/><path d="M6 6h17l5 11-14 7L4 18z" fill="${c.park}"/>
    <g fill="none">${road(r.road6, .8, 'M30 0v64M38 0v64M46 0v64M22 28h34M22 35h34M22 42h34M54 4v44')}${road(r.road5, 1, 'M0 31h66M34 0v64')}${road(r.road4, 1.3, 'M0 12c22 4 40-4 62-2M12 64C16 40 24 20 26 0')}${road(r.road2, 1.7, 'M0 46c26-8 48 0 82-24M50 0c-4 20 6 40 2 64')}${road(r.road1, 2.3, 'M0 24c24-6 34 14 66 12')}</g>
    <rect y="32" width="96" height="32" fill="url(#fade-${name})"/><path d="M16 40 34 22l30-12" fill="none" stroke="${c.route}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M32 53h32" stroke="${c.ink}" stroke-width="5"/><path d="M39 59.500h18" stroke="${c.quiet}" stroke-width="1.6"/>`
  return s
}
function swatch(name) {
  if (!CLASSICS[name]) return themeSwatch(name)
  const c = STYLES[name]
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 96 64'); s.setAttribute('aria-hidden', 'true')
  s.innerHTML = `<rect width="96" height="64" fill="${c.water}"/><path d="M0 0h58c-6 10 6 16 0 26s-20 8-18 20 12 12 10 18H0z" fill="${c.land}"/><path d="M0 40c12-4 18 4 24 24H0z" fill="${c.wood ?? c.land}"/><path d="M0 18c20 4 30-4 52 2" fill="none" stroke="${c.road ?? c.land}" stroke-width="2.5"/><path d="M14 52C22 20 44 48 74 14" fill="none" stroke="${c.route}" stroke-width="2.5" stroke-linecap="round"/><circle cx="14" cy="52" r="4" fill="${c.marker}"/><circle cx="74" cy="14" r="4" fill="${c.marker}"/>`
  return s
}
