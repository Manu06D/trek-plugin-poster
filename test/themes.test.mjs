// The 17 poster themes: palettes left as they are, derived colours that can be read, and styles that can be left again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { FRAME, framed, hasOwnColours, newPhoto, newPoster, openPoster, placePhotos, withDates, withPage, withRoom, withStyle } from '../src/doc.js'
import { areas, fineWidth, wordsOf } from '../src/draw.js'
import { project, unproject } from '../src/geo.js'
import { coordinates, dateRange, dictionaries, setLocale } from '../src/i18n.js'
import { FORMATS, boundsOf, pageOf } from '../src/print.js'
import { CLASSICS, STYLES } from '../src/styles.js'
import { PALETTES, THEMES, apart, contrastOf, mix } from '../src/themes.js'

const step = (key, lat, lng, date) => ({ key, place: key, name: key, lat, lng, day: 1, date, until: date, planned: true })
const trip = { trip: { id: 1, title: 'Sicily', start: '2026-04-03', end: '2026-04-07' }, steps: [step('a', 38.1, 13.4, '2026-04-03'), step('b', 37.1, 15.3, '2026-04-07')] }
const DATES = ['en', 'fr'].map((l) => dateRange('2026-04-03', '2026-04-07', l))
const poster = () => placePhotos(newPoster(trip, { dates: DATES[0] }), trip, [0, 1, 2].map((i) => newPhoto(`p${i}`, { file: i }, { w: 3000, h: 2000, step: 'ab'[i % 2] }))).doc
const names = Object.keys(THEMES)

test('17 themes, named in both languages, with the exact colours of their project', () => {
  assert.equal(names.length, 17)
  for (const l of ['en', 'fr']) assert.deepEqual(Object.keys(dictionaries[l].themes), names)
  assert.equal(PALETTES.autumn.bg + PALETTES.autumn.water + PALETTES.autumn.road_motorway, '#FBF7F0#D8CFC0#8B2500')
  for (const [k, p] of Object.entries(PALETTES)) {
    const s = THEMES[`theme_${k}`]
    assert.deepEqual([s.land, s.ink, s.band, s.water, s.park, ...Object.values(s.classes)], [p.bg, p.text, p.gradient_color, p.water, p.parks, p.road_motorway, p.road_primary, p.road_primary, p.road_secondary, p.road_tertiary, p.road_residential, p.road_default], k)
  }
  // Changes if a palette is ever edited by accident.
  assert.equal(createHash('sha256').update(JSON.stringify(PALETTES)).digest('hex').slice(0, 16), '5b872703f9820bf3')
})
test('in every theme the route stands out and the texts can be read, on the fading map too', () => {
  for (const [k, p] of Object.entries(PALETTES)) {
    const s = THEMES[`theme_${k}`], roads = Object.values(s.classes)
    for (const c of roads) assert.ok(apart(s.route, c) > .12, `${k}: route and road ${c}`)
    for (const c of [p.bg, p.water, p.parks]) assert.ok(apart(s.route, c) > .2, `${k}: route and ground ${c}`)
    assert.ok(contrastOf(s.route, p.bg) >= 3, `${k}: route on the paper`)
    assert.ok(contrastOf(s.ink, p.bg) >= 3, `${k}: title`)
    for (const c of ['small', 'quiet', 'marker']) assert.ok(contrastOf(s[c], p.bg) >= 4.5, `${k}: ${c}`)
    // Behind the small lines the fade leaves at most 16 % of what the map shows.
    for (const c of [...roads, p.water, p.parks]) assert.ok(contrastOf(s.quiet, mix(c, p.bg, .84)) >= 3, `${k}: small text over ${c}`)
  }
})
test('a theme brings its whole look and keeps what the user made', () => {
  const doc = poster(), next = withStyle(doc, 'theme_autumn', DATES), st = STYLES.theme_autumn
  assert.deepEqual([next.view, next.steps, next.format, next.photos.length], [doc.view, doc.steps, doc.format, 3])
  assert.deepEqual([next.route.color, next.route.markerColor, next.route.marker, next.labels, next.rule, next.texts.coords.on, next.band.fade], [st.route, st.marker, 'dot', false, true, true, true])
  for (const [id, t] of Object.entries(next.texts)) { assert.deepEqual([t.font, t.align], ['oswald', 'center']); assert.equal(t.text, doc.texts[id].text) }
  assert.ok(next.photos.every((p) => p.outline.color === st.frame) && next.frame.outline.color === st.frame)
  const { band } = areas(next, pageOf(next.format, next.orient))
  for (const p of next.photos.map(boundsOf)) assert.ok(p.y + p.h <= band.y + .01, 'no photo on the texts')
  assert.equal(hasOwnColours(next), false)
})
test('back to a classic style: its own look, own colours and places included', () => {
  const doc = poster(); doc.route = { ...doc.route, color: '#123456', width: 9 }
  doc.photos[0] = { ...doc.photos[0], y: areas(doc, pageOf('a3', 'portrait')).band.y - boundsOf(doc.photos[0]).h / 2 - 1 } // where the taller text block goes
  doc.texts = { ...doc.texts, title: { ...doc.texts.title, x: 100, y: 90, w: 300 } }
  const themed = withStyle(doc, 'theme_noir', DATES)
  assert.notEqual(themed.photos[0].y, doc.photos[0].y)
  for (const way of [themed, withStyle(themed, 'theme_ocean', DATES)]) {
    const { kept, ...back } = withStyle(way, 'light', DATES)
    assert.deepEqual(back, { ...doc, texts: { ...doc.texts, dates: { ...doc.texts.dates, auto: true } } })
    assert.ok(kept.theme.route.color)
  }
  const dark = withStyle(themed, 'dark', DATES)
  assert.deepEqual([dark.route.color, dark.band.color, dark.texts.title.color], ['#123456', STYLES.dark.band, STYLES.dark.ink])
  // On another paper the moved title goes back to the text area rather than off the page.
  assert.equal(withStyle(withPage(themed, 'a4', 'landscape'), 'light', DATES).texts.title.x, null)
})
test('from theme to theme only the colours change, those chosen by hand stay', () => {
  let doc = withStyle(poster(), names[0], DATES)
  doc = { ...doc, route: { ...doc.route, markerColor: '#abcdef' } }
  for (const k of names.slice(1)) {
    const next = withStyle(doc, k, DATES), s = THEMES[k]
    assert.deepEqual([next.route.color, next.route.markerColor, next.band.color, next.texts.coords.color, next.photos[0].outline.color], [s.route, '#abcdef', s.band, s.quiet, s.frame], k)
    assert.deepEqual([next.view, next.texts.title.size], [doc.view, doc.texts.title.size])
    doc = next
  }
  assert.equal(hasOwnColours(doc), true)
})
test('the seven first styles still only change colours', () => {
  const doc = poster()
  for (const k of Object.keys(CLASSICS)) { const next = withStyle(doc, k); assert.deepEqual([next.texts.title.font, next.band.h, next.route.width, next.kept, next.photos], ['outfit', 215, 4.5, undefined, doc.photos], k) }
})
test('an older poster opens as it was, its dates included', () => {
  const doc = JSON.parse(JSON.stringify(poster()))
  delete doc.rule; delete doc.band.fade; delete doc.texts.coords
  for (const t of Object.values(doc.texts)) for (const k of ['caps', 'spacing', 'auto']) delete t[k]
  const open = openPoster(doc, trip)
  assert.equal(withDates(open, DATES[1]), open)
  assert.deepEqual([open.rule, open.band.fade, open.texts.coords.on, open.texts.title.caps, open.texts.title.spacing, open.style], [false, false, false, false, 0, 'light'])
  // Once on a theme, dates never edited follow the language.
  assert.equal(withDates(withStyle(open, 'theme_forest', DATES), DATES[1]).texts.dates.text, '3–7 avril 2026')
  open.texts.dates.text = 'Automne 2026'
  assert.equal(withDates(withStyle(open, 'theme_forest', DATES), DATES[1]).texts.dates.text, 'Automne 2026')
})
test('a theme\'s frame colour does not follow the user to their next poster', () => {
  const frame = { shape: 'square', size: 'S', outline: { color: THEMES.theme_noir.frame, width: 4 } }
  assert.deepEqual(newPoster({ ...trip, frame }).frame, { ...frame, outline: { color: FRAME.outline.color, width: 4 } })
  assert.equal(framed(frame).shape, 'square')
})
test('fine lines: at least a tenth of a millimetre on every paper, and little wider on a large one', () => {
  const mm = (w, f) => { const p = pageOf(f, 'portrait'); return fineWidth(w, p) * p.mm }
  for (const f of Object.keys(FORMATS)) assert.ok(mm(.4, f) >= .1, f)
  assert.ok(mm(1, '50x70') / mm(1, 'a4') < 1.6, 'the sheet is 2.4 times wider')
})
test('coordinates in the language of the interface', () => {
  try {
    assert.equal(coordinates({ lat: 37.6012, lng: 14.0154 }), '37.6012° N / 14.0154° E')
    assert.equal(coordinates({ lat: -34.6, lng: -58.38 }), '34.6000° S / 58.3800° W')
    setLocale('fr'); assert.equal(coordinates({ lat: 37.6012, lng: -2.5 }), '37,6012° N / 2,5000° O')
  } finally { setLocale('en') }
  const back = unproject(project(-34.6, -58.38)); assert.ok(Math.abs(back.lat + 34.6) < 1e-9 && Math.abs(back.lng + 58.38) < 1e-9)
  assert.ok(Math.abs(unproject({ x: 1.25, y: .5 }).lng + 90) < 1e-9, 'past the date line')
})
test('coordinates give the middle of the map one sees', () => {
  const doc = poster(), page = pageOf('a3', 'portrait'), { free } = areas(doc, page)
  assert.equal(wordsOf(doc, 'coords'), coordinates(unproject({ x: doc.view.x, y: doc.view.y + (free.y + free.h / 2 - page.H / 2) * doc.view.s })))
  assert.equal(wordsOf(withStyle(doc, 'theme_noir', DATES), 'coords'), coordinates(unproject(doc.view)))
})
test('a wide border goes with every style and can be taken off again', () => {
  for (const k of Object.keys(STYLES)) {
    const doc = withStyle(poster(), k, DATES), wide = withRoom(doc, { border: 52 }), page = pageOf('a3', 'portrait'), { free } = areas(wide, page)
    for (const p of wide.photos.map(boundsOf)) assert.ok(p.x >= free.x - .01 && p.x + p.w <= free.x + free.w + .01, k)
    assert.deepEqual({ ...withRoom(wide, { border: 0 }), photos: doc.photos }, doc, k)
    assert.equal(withStyle(wide, k === 'light' ? 'theme_noir' : 'light', DATES).border, 52, 'and stays when the style changes')
  }
})
