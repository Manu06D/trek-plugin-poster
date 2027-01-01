// Posters without a trip: what the page does to one, who may reach it, and the search for places.
import test from 'node:test'
import assert from 'node:assert/strict'
import storeLib from '../server/lib/store.js'
import placesLib from '../server/lib/places.js'
import { fitTrip } from '../src/doc.js'
import { anchors } from '../src/draw.js'
import { freeTrip, newFree, readPosition, tripOf, withPeriod, withStep, withStepMoved, withoutStep } from '../src/free.js'
import { pageOf } from '../src/print.js'
import { plugin, world } from './world.mjs'

const make = (more = {}, dates = '') => newFree({ name: 'Iceland', ...more }, { frame: null, dates })
const at = (key, lat, lng) => ({ key, name: key.toUpperCase(), lat, lng })
const three = () => [at('a', 64.1, -21.9), at('b', 63.4, -19), at('c', 65.7, -18.1)].reduce((d, s) => withStep(d, s), make())
const keys = (d) => d.free.steps.map((s) => s.key)

test('a blank poster starts with its name as title, no step and no date', () => {
  const d = make()
  assert.deepEqual(d.free, { name: 'Iceland', start: null, end: null, steps: [] })
  assert.equal(d.texts.title.text, 'Iceland')
  assert.equal(d.photos.length, 0)
  assert.ok(Object.values(d.view).every(Number.isFinite))
  assert.ok(JSON.stringify(d).length < 10000)
})
test('steps are added at the end, moved and removed; photos of a removed step stay on the poster', () => {
  const d = three()
  assert.deepEqual(keys(d), ['a', 'b', 'c'])
  assert.deepEqual(keys(withStepMoved(d, 'c', -1)), ['a', 'c', 'b'])
  assert.equal(withStepMoved(d, 'a', -1), d); assert.equal(withStepMoved(d, 'c', 1), d)
  const withPhotos = { ...d, steps: { b: { name: 'Vik' } }, photos: [{ id: 1, step: 'b', lat: 65.6, lng: -18 }, { id: 2, step: 'b' }, { id: 3, step: 'a' }] }
  const out = withoutStep(withPhotos, 'b')
  assert.deepEqual(keys(out), ['a', 'c'])
  assert.equal('b' in out.steps, false)
  assert.equal(out.photos.length, 3)
  assert.ok(['c', null].includes(out.photos[0].step)); assert.equal(out.photos[1].step, null); assert.equal(out.photos[2].step, 'a')
  assert.deepEqual(keys(d), ['a', 'b', 'c'], 'the former poster is untouched, for undo')
})
test('the map follows the steps until the user frames it, and never moves for a step chosen on it', () => {
  const d = three(), fit = fitTrip(d, tripOf(d), pageOf(d.format, d.orient))
  assert.ok(Math.abs(d.view.x - fit.x) < 1e-9 && Math.abs(d.view.s / fit.s - 1) < 1e-6)
  const mine = { ...d, view: { ...d.view, s: d.view.s * 1.5 } }
  assert.deepEqual(withStep(mine, at('d', 64.5, -20)).view, mine.view, 'in sight: the area stays')
  assert.notDeepEqual(withStep(mine, at('d', -33.9, 151.2)).view, mine.view, 'out of sight: shown')
  assert.deepEqual(withStep(d, at('d', -33.9, 151.2), { still: true }).view, d.view)
})
test('without steps the chosen area is what "fit" keeps', () => {
  const d = make(), mine = { ...d, view: { x: .52, y: .34, s: 1e-5 } }, v = fitTrip(mine, tripOf(mine), pageOf(d.format, d.orient))
  assert.ok(Math.abs(v.x - .52) < .01 && Math.abs(v.y - .34) < .01 && v.s < 1e-4, JSON.stringify(v))
})
test('a photo taken far from the area has a line only if there is a step to lead to', () => {
  const d = make(), page = pageOf(d.format, d.orient), p = { id: 'p', x: 500, y: 500, size: 200, lat: -40, lng: 170, step: null, link: true }
  const view = { x: .45, y: .25, s: 1e-5 }
  assert.equal(anchors({ ...d, photos: [p] }, page, view, [])(p), undefined)
  const { free, ...trip } = d
  assert.ok(free && anchors({ ...trip, photos: [p] }, page, view, [])(p), 'posters of trips are drawn as before')
})
test('dates come, change and go; a text written by hand stays', () => {
  const d = make(), dated = withPeriod(d, { start: '2026-06-01', end: '2026-06-04' }, '1 – 4 June')
  assert.deepEqual([dated.free.start, dated.free.end, dated.texts.dates.text], ['2026-06-01', '2026-06-04', '1 – 4 June'])
  const none = withPeriod(dated, {}, '')
  assert.deepEqual([none.free.start, none.free.end, none.texts.dates.text], [null, null, ''])
  const hand = { ...dated, texts: { ...dated.texts, dates: { ...dated.texts.dates, text: 'One summer', auto: false } } }
  assert.equal(withPeriod(hand, { start: '2027-01-01' }, '1 January').texts.dates.text, 'One summer')
})
test('the trip given to the rest of the plugin is always the poster as it is now', () => {
  let d = make()
  const trip = freeTrip({ trip: { id: -5, title: 'old' }, steps: [], files: [] }, () => d)
  d = withStep({ ...d, free: { ...d.free, name: 'New', start: '2026-06-01' } }, at('a', 1, 2))
  assert.deepEqual([trip.trip.id, trip.trip.title, trip.trip.end, trip.steps.length, trip.steps[0].planned], [-5, 'New', '2026-06-01', 1, true])
  assert.equal(trip.steps, trip.steps, 'the same list as long as nothing changes')
})
test('a position typed by hand is read, a name is not', () => {
  assert.deepEqual(readPosition('48.636, -1.511'), { lat: 48.636, lng: -1.511 })
  assert.deepEqual(readPosition('48,636 ; -1,511'), { lat: 48.636, lng: -1.511 })
  for (const x of ['Paris', '75001', '120, 5', '12 rue de Rome', '']) assert.equal(readPosition(x), null, x)
})

// -- on the server

const asked = (api, n) => [
  ['GET', '/trip', { trip: n }], ['POST', '/poster', { trip: n, doc: make(), rev: 1 }], ['POST', '/poster', { trip: n, doc: make(), rev: 0 }], ['POST', '/poster/reset', { trip: n }], ['POST', '/free/rename', { id: n, name: 'Mine' }],
  ['POST', '/asset', { trip: n, kind: 'photo', parts: 1, size: 3 }], ['GET', '/recorded', { trip: n, source: 'dawarich' }], ['POST', '/export', { trip: n, parts: 1, size: 3 }],
].map(async ([m, p, input]) => [p, (await api(m, p, input)).error])
async function asset(api, trip) {
  const { id } = await api('POST', '/asset', { trip, kind: 'photo', name: 'x', parts: 1, size: 3 })
  await api('POST', '/asset/part', { id, seq: 0, data: 'abc' })
  assert.equal((await api('POST', '/asset/done', { id })).ok, true)
  return id
}

test('a blank poster is created, listed, saved, renamed, reopened and deleted', async () => {
  const api = (await world()).as(1), { id } = await api('POST', '/free', { doc: make({ start: '2026-06-01', end: '2026-06-04' }) })
  assert.ok(id < 0)
  const [row] = (await api('GET', '/trips')).free
  assert.deepEqual([row.id, row.name, row.start, row.end, row.steps], [id, 'Iceland', '2026-06-01', '2026-06-04', 0])
  const d = withStep(make(), at('a', 64, -21))
  assert.equal((await api('POST', '/poster', { trip: id, doc: d, rev: 1 })).rev, 2)
  assert.equal((await api('POST', '/poster', { trip: id, doc: d, rev: 1 })).error, 'savedElsewhere')
  assert.equal((await api('POST', '/free/rename', { id, name: '  North ' })).rev, 3)
  const open = await api('GET', '/trip', { trip: id })
  assert.deepEqual([open.trip.title, open.poster.doc.texts.title.text, open.poster.doc.free.steps.length, open.files], ['North', 'North', 1, []])
  await api('POST', '/poster', { trip: id, doc: { ...open.poster.doc, texts: { ...open.poster.doc.texts, title: { ...open.poster.doc.texts.title, text: 'By hand' } } }, rev: 3 })
  await api('POST', '/free/rename', { id, name: 'South' })
  assert.equal((await api('GET', '/trip', { trip: id })).poster.doc.texts.title.text, 'By hand')
  const photo = await asset(api, id), late = await api('POST', '/asset', { trip: id, kind: 'photo', name: 'x', parts: 1, size: 3 })
  await api('POST', '/asset/part', { id: late.id, seq: 0, data: 'abc' })
  assert.equal((await api('POST', '/poster/reset', { trip: id })).ok, true)
  assert.deepEqual((await api('GET', '/trips')).free, [])
  assert.equal((await api('GET', '/asset', { id: photo })).error, 'notFound')
  assert.equal((await api('POST', '/asset/done', { id: late.id })).error, 'forbidden', 'a photo that arrives after is not kept')
  assert.equal((await api('POST', '/poster', { trip: id, doc: d, rev: 0 })).error, 'forbidden', 'a window left open does not bring it back')
})
test('nobody else reads, changes, exports or deletes it, on any route', async () => {
  const { as, db } = await world(), me = as(1), { id } = await me('POST', '/free', { doc: make() }), photo = await asset(me, id)
  const pdf = await me('POST', '/export', { trip: id, parts: 1, size: 4 })
  await me('POST', '/export/part', { id: pdf.id, seq: 0, data: Buffer.from('%PDF').toString('base64') })
  const before = await db.query('SELECT * FROM posters')
  for (const user of [2, 3]) {
    const other = as(user)
    for (const [p, error] of await Promise.all(asked(other, id))) assert.equal(error, 'forbidden', `user ${user} on ${p}`)
    assert.deepEqual((await other('GET', '/trips')).free, [])
    assert.equal((await other('GET', '/asset', { id: photo })).error, 'notFound')
    await other('POST', '/asset/delete', { trip: id, ids: [photo] })
    assert.equal((await other('POST', '/export/part', { id: pdf.id, seq: 0, data: 'AAAA' })).ok, false)
    assert.equal((await other('GET', '/export/trip-poster-a4.pdf', { id: pdf.id })).status, 404)
    await other('POST', '/orphans/delete')
  }
  assert.deepEqual(await db.query('SELECT * FROM posters'), before)
  assert.equal((await me('GET', '/asset', { id: photo })).data, 'abc')
})
test('what is wrong is refused, and the number of posters is limited', async () => {
  const api = (await world()).as(1), d = make()
  for (const bad of [null, {}, { ...d, free: undefined }, { ...d, free: { ...d.free, steps: 'x' } }, { ...d, free: { ...d.free, start: '2026-13-45' } }, { ...d, free: { ...d.free, name: 5 } }, { ...d, free: { ...d.free, steps: Array(201).fill(at('a', 1, 1)) } }]) assert.equal((await api('POST', '/free', { doc: bad })).error, 'badRequest')
  const { id } = await api('POST', '/free', { doc: d })
  assert.equal((await api('POST', '/poster', { trip: id, doc: { v: 1, photos: [] }, rev: 1 })).error, 'badRequest')
  assert.equal((await api('POST', '/free/rename', { id, name: '  ' })).error, 'badRequest')
  assert.equal((await api('POST', '/free/rename', { id: 1, name: 'x' })).error, 'badRequest')
  assert.equal((await api('GET', '/file', { trip: id, file: 3 })).error, 'badRequest')
  assert.equal((await api('GET', '/recorded', { trip: id, source: 'trip' })).error, 'badRequest')
  for (let i = 1; i < storeLib.LIMITS.free; i++) assert.equal((await api('POST', '/free', { doc: d })).ok, true)
  assert.equal((await api('POST', '/free', { doc: d })).error, 'tooManyFree')
  assert.equal((await api('GET', '/trips')).free.length, storeLib.LIMITS.free)
})
test('Dawarich needs the dates of the saved poster', async () => {
  const api = (await world()).as(1, { dawarich_url: 'https://dawarich.example', dawarich_key: 'k' }), { id } = await api('POST', '/free', { doc: make() })
  assert.equal((await api('GET', '/recorded', { trip: id, source: 'dawarich' })).error, 'noDates')
})
test('posters of trips stay as they were beside blank ones, which "unreachable posters" never touches', async () => {
  const { as, db } = await world(), me = as(1), d = { v: 1, photos: [], route: {}, style: 'dark' }
  await me('POST', '/poster', { trip: 1, doc: d, rev: 0 })
  await db.exec('INSERT INTO posters (user_id, trip_id, doc, rev, updated_at) VALUES (1, 99, ?, 1, ?)', JSON.stringify(d), '2026-01-01')
  const { id } = await me('POST', '/free', { doc: make() })
  assert.equal((await me('GET', '/trips')).orphans, 1)
  await me('POST', '/orphans/delete')
  const left = await me('GET', '/trips')
  assert.deepEqual([left.orphans, left.free.map((x) => x.id)], [0, [id]])
  await me('POST', '/poster/reset', { trip: id })
  assert.deepEqual((await me('GET', '/trip', { trip: 1 })).poster, { doc: d, rev: 1 })
})
test('blank posters are in the export of a user\'s data and go with their account', async () => {
  const { as, db } = await world(), me = as(1), other = as(2), mine = (await me('POST', '/free', { doc: make() })).id, theirs = (await other('POST', '/free', { doc: make({ name: 'Theirs' }) })).id
  await asset(me, mine)
  const out = await plugin.exportUserData({ userId: 1 }, { db })
  assert.deepEqual([out.posters.map((p) => p.doc.free.name), out.added.length], [['Iceland'], 1])
  await plugin.deleteUserData({ userId: 1 }, { db })
  assert.deepEqual((await me('GET', '/trips')).free, [])
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM assets'))[0].n + (await db.query('SELECT COUNT(*) AS n FROM parts'))[0].n, 0)
  assert.deepEqual((await other('GET', '/trips')).free.map((x) => x.id), [theirs])
})

// -- the search

const answer = (features) => new Response(JSON.stringify({ features }), { headers: { 'content-type': 'application/json' } })
const paris = { geometry: { coordinates: [2.35, 48.85] }, properties: { name: 'Paris', country: 'France', state: 'Île-de-France', extent: [2.2, 48.9, 2.5, 48.8] } }
function search(reply) {
  const calls = []
  let now = 0
  const box = placesLib.placesBox({ clock: () => now, turn: (f) => f(), fetch: async (url, init) => { calls.push({ url: String(url), init }); return reply() } })
  return { box, calls, later: (ms) => { now += ms } }
}
test('the search sends the words and the language, nothing else, and remembers the answer for a day', async () => {
  const { box, calls, later } = search(() => answer([paris, paris, { geometry: {}, properties: { name: 'x' } }, { geometry: { coordinates: [1, 99] }, properties: { name: 'y' } }]))
  assert.deepEqual(await box.search('  Paris ', 'fr'), [{ name: 'Paris', where: 'Île-de-France, France', lat: 48.85, lng: 2.35, extent: [2.2, 48.9, 2.5, 48.8] }])
  await box.search('PARIS', 'fr')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://photon.komoot.io/api/?q=Paris&lang=fr&limit=8')
  assert.deepEqual(calls[0].init.headers, { accept: 'application/json', 'user-agent': 'Trip Poster plugin for TREK' })
  assert.equal(calls[0].init.body, undefined)
  later(25 * 3600 * 1000); await box.search('Paris', 'de')
  assert.match(calls[1].url, /lang=en/)
})
test('the search says what goes wrong', async () => {
  for (const [reply, code] of [[() => new Response('', { status: 429 }), 'refused'], [() => new Response('', { status: 500 }), 'unreachable'], [() => new Response('<html>'), 'unreachable'], [() => { throw new TypeError('fetch failed') }, 'unreachable']]) await assert.rejects(search(reply).box.search('Paris', 'en'), { code })
  const { box, calls } = search(() => answer([]))
  for (const bad of ['', 'x', 'x'.repeat(101)]) await assert.rejects(box.search(bad, 'en'), { code: 'badRequest' })
  assert.equal(calls.length, 0)
})
test('searches are spaced out: one a second for everybody', async () => {
  const at = []
  const box = placesLib.placesBox({ fetch: async () => { at.push(Date.now()); return answer([]) } })
  await Promise.all(['aa', 'bb', 'cc'].map((q) => box.search(q, 'en')))
  assert.ok(at[1] - at[0] > 900 && at[2] - at[1] > 900, String(at))
})
