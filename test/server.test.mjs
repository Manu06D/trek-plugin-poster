// The server routes, seen from the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import storeLib from '../server/lib/store.js'
import exportsLib from '../server/lib/exports.js'
import { TRIPS, plugin, world } from './world.mjs'

const doc = (more) => ({ v: 1, photos: [], route: {}, ...more })
async function addAsset(api, trip = 1, data = ['abc', 'def'], kind = 'photo') {
  const { id } = await api('POST', '/asset', { trip, kind, name: 'x', parts: data.length, size: data.join('').length })
  for (const [seq, d] of data.entries()) assert.equal((await api('POST', '/asset/part', { id, seq, data: d })).ok, true)
  assert.equal((await api('POST', '/asset/done', { id })).ok, true)
  return id
}

test('a poster is saved, reopened as it was, and started over', async () => {
  const api = (await world()).as(1), d = doc({ style: 'dark', photos: [{ id: 'p', x: 12.5, src: { file: 3 } }] })
  assert.equal((await api('GET', '/trip', { trip: 1 })).poster, null)
  assert.deepEqual(await api('POST', '/poster', { trip: 1, doc: d, rev: 0 }), { ok: true, rev: 1 })
  assert.deepEqual((await api('GET', '/trip', { trip: 1 })).poster, { doc: d, rev: 1 })
  assert.equal((await api('POST', '/poster', { trip: 1, doc: d, rev: 1 })).rev, 2)
  assert.equal((await api('GET', '/trips')).trips.find((t) => t.id === 1).poster != null, true)
  await api('POST', '/poster/reset', { trip: 1 })
  assert.equal((await api('GET', '/trip', { trip: 1 })).poster, null)
})
test('the default frame is remembered for this user only, and only when they change it', async () => {
  const { as, db } = await world(), me = as(1), frame = { shape: 'square', size: 'S', outline: { color: '#aabbcc', width: 10 } }
  const frameOf = async (api, trip = 1) => (await api('GET', '/trip', { trip })).frame
  assert.equal(await frameOf(me), null)
  await me('POST', '/poster', { trip: 1, doc: doc({ frame }), rev: 0 })
  assert.equal(await frameOf(me), null, 'saving an older poster does not change the habit')
  await me('POST', '/poster', { trip: 1, doc: doc({ frame }), rev: 1, prefer: true })
  assert.deepEqual(await frameOf(me, 2), frame)
  assert.equal(await frameOf(as(2)), null)
  for (const bad of [null, { ...frame, shape: 'star' }, { ...frame, size: 9 }, { ...frame, outline: { color: 'url(x)', width: 1 } }, { ...frame, outline: { color: '#aabbcc', width: 99 } }]) assert.equal((await me('POST', '/poster', { trip: 2, doc: doc({ frame: bad }), rev: 0, prefer: true })).error ?? 'ok', 'ok') || await me('POST', '/poster/reset', { trip: 2 })
  assert.deepEqual(await frameOf(me), frame, 'nonsense is ignored')
  await me('POST', '/poster/reset', { trip: 1 })
  assert.deepEqual(await frameOf(me), frame, 'kept after starting over')
  assert.deepEqual((await plugin.exportUserData({ userId: 1 }, { db })).default_frame, frame)
  await plugin.deleteUserData({ userId: 1 }, { db })
  assert.equal(await frameOf(me), null)
})
test('a copy saved elsewhere is not overwritten', async () => {
  const api = (await world()).as(1)
  await api('POST', '/poster', { trip: 1, doc: doc(), rev: 0 })
  assert.equal((await api('POST', '/poster', { trip: 1, doc: doc(), rev: 0 })).error, 'savedElsewhere')
  await api('POST', '/poster', { trip: 1, doc: doc(), rev: 1 })
  assert.equal((await api('POST', '/poster', { trip: 1, doc: doc(), rev: 1 })).error, 'savedElsewhere')
})
test('someone who cannot see the trip reaches nothing, on any route', async () => {
  const { as } = await world(), owner = as(1), stranger = as(3)
  await owner('POST', '/poster', { trip: 1, doc: doc(), rev: 0 })
  const id = await addAsset(owner)
  assert.deepEqual((await stranger('GET', '/trips')).trips, [])
  for (const [m, p, input] of [['GET', '/trip', { trip: 1 }], ['POST', '/poster', { trip: 1, doc: doc(), rev: 0 }], ['POST', '/poster/reset', { trip: 1 }], ['GET', '/file', { trip: 1, file: 3 }], ['POST', '/asset', { trip: 1, kind: 'photo', parts: 1, size: 3 }], ['GET', '/recorded', { trip: 1 }], ['POST', '/export', { trip: 1, parts: 1, size: 10 }]]) assert.equal((await stranger(m, p, input)).error, 'forbidden', p)
  assert.equal((await stranger('GET', '/asset', { id })).error, 'notFound')
})
test('another member of the trip sees neither the poster, nor its photos, nor the recorded route', async () => {
  const { as, db } = await world(), me = as(1), other = as(2)
  const photo = await addAsset(me), line = await addAsset(me, 1, ['[{"m":"g"}]'], 'track')
  await me('POST', '/poster', { trip: 1, doc: doc({ photos: [{ src: { asset: photo } }], route: { recorded: { asset: line } } }), rev: 0 })
  assert.equal((await other('GET', '/trip', { trip: 1 })).poster, null)
  for (const id of [photo, line]) assert.equal((await other('GET', '/asset', { id })).error, 'notFound')
  await other('POST', '/poster/reset', { trip: 1 })
  assert.equal((await me('GET', '/asset', { id: line })).data, '[{"m":"g"}]')
  const { id } = await me('POST', '/asset', { trip: 1, kind: 'photo', parts: 1, size: 3 })
  assert.equal((await other('POST', '/asset/part', { id, seq: 0, data: 'abc' })).error, 'notFound')
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM parts WHERE asset_id = ?', id))[0].n, 0)
})
test('access to the trip lost means access to the poster\'s photos lost', async () => {
  const { as } = await world(), api = as(2), id = await addAsset(api)
  TRIPS[1].members = [1]
  try {
    assert.equal((await api('GET', '/asset', { id })).error, 'forbidden')
    await addAsset(as(1))
  } finally { TRIPS[1].members = [1, 2] }
})
test('trip files: pictures only, never videos', async () => {
  const api = (await world()).as(1)
  assert.deepEqual((await api('GET', '/trip', { trip: 1 })).files.map((f) => f.name), ['a.jpg'])
  assert.equal((await api('GET', '/file', { trip: 1, file: 3 })).data, 'AAAA')
  assert.equal((await api('GET', '/file', { trip: 1, file: 4 })).error, 'notPicture')
  assert.equal((await api('GET', '/file', { trip: 1, file: 99 })).error, 'fileGone')
})
test('an empty trip opens', async () => {
  const r = await (await world()).as(1)('GET', '/trip', { trip: 2 })
  assert.deepEqual([r.ok, r.steps, r.files, r.gpx, r.poster], [true, [], [], 0, null])
})
test('photo parts: resent ones are harmless, missing ones are noticed, limits hold', async () => {
  const { as, db } = await world(), api = as(1)
  const { id } = await api('POST', '/asset', { trip: 1, kind: 'photo', parts: 2, size: 6 })
  for (let i = 0; i < 2; i++) assert.equal((await api('POST', '/asset/part', { id, seq: 0, data: 'abc' })).ok, true)
  assert.equal((await api('POST', '/asset/part', { id, seq: 5, data: 'abc' })).error, 'notFound')
  assert.equal((await api('POST', '/asset/done', { id })).error, 'incomplete')
  assert.equal((await api('POST', '/asset', { trip: 1, kind: 'photo', parts: 1, size: 9 * 1024 * 1024 })).error, 'photoTooBig')
  await db.exec("INSERT INTO assets VALUES ('big', 1, 1, 'photo', '{}', 1, 83886000, 1, '2026-01-01')")
  assert.equal((await api('POST', '/asset', { trip: 1, kind: 'photo', parts: 1, size: 5000 })).error, 'userFull')
  assert.equal((await as(2)('POST', '/asset', { trip: 1, kind: 'photo', parts: 1, size: 5000 })).ok, true)
})
test('photos the saved poster no longer uses are dropped after a day', async () => {
  const { as, db } = await world(), api = as(1), keep = await addAsset(api), old = await addAsset(api), recent = await addAsset(api)
  await db.exec("UPDATE assets SET created_at = '2020-01-01' WHERE id IN (?, ?)", keep, old)
  await api('POST', '/poster', { trip: 1, doc: doc({ photos: [{ src: { asset: keep } }] }), rev: 0 })
  await api('GET', '/trip', { trip: 1 })
  assert.deepEqual((await db.query('SELECT id FROM assets')).map((r) => r.id).sort(), [keep, recent].sort())
})
test('the Dawarich key never leaves the server', async () => {
  const { as, logs } = await world(), api = as(1, { dawarich_url: 'https://dawarich.test', dawarich_key: 's3cret' })
  const real = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('boom s3cret') }
  try {
    const trip = await api('GET', '/trip', { trip: 1 }), rec = await api('GET', '/recorded', { trip: 1 })
    assert.equal(trip.dawarich, true)
    assert.equal(rec.error, 'unreachable')
    assert.ok(!JSON.stringify([trip, rec, logs]).includes('s3cret') && !JSON.stringify(trip).includes('dawarich.test'))
  } finally { globalThis.fetch = real }
  assert.equal((await as(1)('GET', '/recorded', { trip: 1 })).error, 'notSetUp')
})
test('an exported PDF is handed to its author only', async () => {
  const { as } = await world(), me = as(1), pdf = '%PDF-1.4 hello'
  const { id } = await me('POST', '/export', { trip: 1, parts: 2, size: pdf.length })
  await me('POST', '/export/part', { id, seq: 1, data: pdf.slice(5) })
  assert.equal((await as(2)('POST', '/export/part', { id, seq: 0, data: 'x' })).error, 'exportGone')
  await me('POST', '/export/part', { id, seq: 0, data: pdf.slice(0, 5) })
  assert.equal((await me('POST', '/export/done', { id })).ok, true)
  const got = await me('GET', '/export/trip-poster-a4.pdf', { id })
  assert.deepEqual([got.status, got.headers['content-type'], got.body], [200, 'application/pdf', pdf])
  assert.equal((await as(2)('GET', '/export/trip-poster-a4.pdf', { id })).status, 404)
})
test('an export expires', () => {
  let now = 0
  const box = exportsLib.exportsBox(() => now)
  box.begin(1, 1, 'a', 1, 5); box.part(1, 'a', 0, '%PDF-'); box.finish(1, 'a')
  assert.equal(box.take(1, 'a').body, '%PDF-')
  now = 11 * 60 * 1000
  assert.throws(() => box.take(1, 'a'), { code: 'exportGone' })
})
test('a deleted account leaves nothing, an export of its data holds the recorded route', async () => {
  const { as, db } = await world(), line = await addAsset(as(1), 1, ['[1]'], 'track')
  await as(1)('POST', '/poster', { trip: 1, doc: doc({ route: { recorded: { asset: line } } }), rev: 0 })
  await as(2)('POST', '/poster', { trip: 1, doc: doc(), rev: 0 })
  const ctx = { db }
  assert.equal((await plugin.exportUserData({ userId: 1 }, ctx)).recorded_routes[0].line, '[1]')
  await plugin.deleteUserData({ userId: 1 }, ctx)
  await plugin.deleteUserData({ userId: 1 }, ctx)
  assert.deepEqual((await db.query('SELECT user_id FROM posters')).map((r) => r.user_id), [2])
  assert.equal((await db.query('SELECT COUNT(*) AS n FROM parts'))[0].n, 0)
})
test('Postgres placeholders are numbered in order', () => assert.equal(storeLib.numbered('a = ? AND b IN (?, ?)'), 'a = $1 AND b IN ($2, $3)'))
