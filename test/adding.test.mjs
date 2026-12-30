import assert from 'node:assert/strict'
import test from 'node:test'
import uploadsLib from '../server/lib/uploads.js'
import { History } from '../src/doc.js'
import { autoPlace } from '../src/place.js'
import { each, lane } from '../src/work.js'
import { world } from './world.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const rows = async (db, table) => (await db.query(`SELECT COUNT(*) AS n FROM ${table}`))[0].n
async function send(api, texts, upTo = texts.length) {
  const { id } = await api('POST', '/asset', { trip: 1, kind: 'photo', name: 'p', parts: texts.length, size: texts.join('').length })
  for (let seq = 0; seq < upTo; seq++) assert.equal((await api('POST', '/asset/part', { id, seq, data: texts[seq] })).ok, true)
  return id
}

test('a lane holds the others back, and goes on after a failure', async () => {
  const run = lane(2), order = []
  let now = 0, most = 0
  const job = (i) => run(async () => { most = Math.max(most, ++now); await wait(5); now--; order.push(i); if (i === 1) throw new Error('no') })
  const out = await Promise.allSettled([0, 1, 2, 3, 4].map(job))
  assert.deepEqual([most, order.length, out.filter((x) => x.status === 'rejected').length], [2, 5, 1])
})
test('one failure leaves the others alone, a hopeless one fails those not started, a stop ends quietly', async () => {
  const run = async (work, more = {}) => {
    const done = [], bad = [], stop = new AbortController()
    await each([0, 1, 2, 3, 4, 5], { width: 2, signal: stop.signal, work: async (x) => { await wait(1); await work(x, stop); done.push(x) }, failed: (x, e) => bad.push([x, e.message]), ...more })
    return { done, bad }
  }
  const one = await run((x) => { if (x === 2) throw new Error('bad') })
  assert.deepEqual([one.done.sort(), one.bad], [[0, 1, 3, 4, 5], [[2, 'bad']]])
  const full = await run((x) => { if (x === 2) throw new Error('full') }, { hopeless: (e) => e.message === 'full' })
  assert.equal(full.done.length + full.bad.length, 6)
  assert.ok(full.bad.length >= 3 && full.bad.every(([, m]) => m === 'full'))
  const stopped = await run((x, stop) => { if (x === 2) { stop.abort(); throw new Error('abort') } })
  assert.deepEqual(stopped.bad, [])
  assert.ok(stopped.done.length < 5)
})
test('photos that arrive while the user edits stay one step, which can be taken out', () => {
  const start = { photos: [], title: 'a' }, h = new History(start), add = (id) => (d) => ({ ...d, photos: [...d.photos, id] })
  h.set(add(1)(start)); h.seal()
  h.set({ ...h.doc, title: 'b' })
  h.amend(start, add(2))
  assert.deepEqual(h.doc, { photos: [1, 2], title: 'b' })
  h.undo(); assert.deepEqual(h.doc, { photos: [1, 2], title: 'a' })
  h.amend(start, add(3)); h.redo(); assert.deepEqual(h.doc, { photos: [1, 2, 3], title: 'b' })
  h.undo(); h.undo(); assert.equal(h.doc, start)
  h.redo(); h.redo()
  h.amend(start, (d) => ({ ...d, photos: [] })); h.drop(start)
  assert.deepEqual([h.doc, h.past], [{ photos: [], title: 'b' }, [start]])
  const alone = new History(start)
  alone.set(add(1)(start)); alone.amend(start, (d) => ({ ...d, photos: [] })); alone.drop(start)
  assert.deepEqual([alone.doc, alone.past.length], [start, 0])
})
test('a photo leaves room for those that follow', () => {
  const area = { x: 0, y: 0, w: 400, h: 400 }, item = { id: 'a', w: 180, h: 140, ax: 200, ay: 200 }
  assert.equal(autoPlace([item], { area })[0].scale, 1)
  assert.ok(autoPlace([item], { area, coming: 11 })[0].scale < .7)
})
test('an interrupted photo never reaches the database, a finished one is written once', async () => {
  const { as, db } = await world(), api = as(1)
  const half = await send(api, ['abc', 'def'], 1)
  assert.deepEqual([await rows(db, 'assets'), await rows(db, 'parts')], [0, 0])
  assert.equal((await api('POST', '/asset/done', { id: half })).error, 'incomplete')
  const id = await send(api, ['abc', 'def'])
  assert.equal((await as(2)('POST', '/asset/part', { id, seq: 0, data: 'xxx' })).error, 'notFound')
  assert.equal((await as(2)('POST', '/asset/done', { id })).error, 'notFound')
  for (let i = 0; i < 2; i++) assert.equal((await api('POST', '/asset/done', { id })).ok, true) // the first answer may get lost
  assert.deepEqual([await rows(db, 'assets'), await rows(db, 'parts'), (await api('GET', '/asset', { id })).data], [1, 2, 'abcdef'])
})
test('a photo costs few storage calls, however many parts it has', async () => {
  const { as, db } = await world(), api = as(1)
  let calls = 0
  for (const k of ['query', 'exec', 'tx']) { const was = db[k]; db[k] = (...a) => { calls++; return was(...a) } }
  await api('POST', '/asset/done', { id: await send(api, Array.from({ length: 30 }, () => 'x'.repeat(50))) })
  assert.ok(calls <= 2, `${calls} calls`)
})
test('a stopped addition is deleted, but not what the saved poster shows nor what belongs to others', async () => {
  const { as, db } = await world(), api = as(1), ids = []
  for (const who of [api, api, as(2)]) { const id = await send(who, ['abc']); await who('POST', '/asset/done', { id }); ids.push(id) }
  const open = await send(api, ['abc', 'def'], 1)
  await api('POST', '/poster', { trip: 1, doc: { v: 1, photos: [{ src: { asset: ids[0] } }] }, rev: 0 })
  assert.equal((await api('POST', '/asset/delete', { trip: 1, ids: [...ids, open] })).ok, true)
  assert.deepEqual((await db.query('SELECT id FROM assets')).map((r) => r.id).sort(), [ids[0], ids[2]].sort())
  assert.equal((await api('POST', '/asset/part', { id: open, seq: 1, data: 'def' })).error, 'notFound')
  assert.equal(await rows(db, 'parts'), 2)
  assert.equal((await api('POST', '/asset/delete', { trip: 1, ids: 'x' })).error, 'badRequest')
})
test('photos on their way count towards the space, and are forgotten when nothing comes any more', async () => {
  const { as, db } = await world(), api = as(1), MB = 1024 * 1024
  await db.exec("INSERT INTO assets VALUES ('big', 1, 1, 'photo', '{}', 1, ?, 1, '2026-01-01')", 74 * MB)
  const begin = () => api('POST', '/asset', { trip: 1, kind: 'photo', parts: 1, size: 4 * MB })
  const first = await begin()
  assert.deepEqual([first.ok, (await begin()).error], [true, 'userFull'])
  await api('POST', '/asset/delete', { trip: 1, ids: [first.id] })
  assert.equal((await begin()).ok, true)
  let now = 0
  const box = uploadsLib.uploadsBox(() => now), one = { kind: 'photo', parts: 2, size: 8 * MB }
  box.begin(1, 1, 'a', one); box.begin(1, 1, 'b', one)
  assert.throws(() => box.begin(1, 1, 'c', one), { code: 'busy' })
  now = 4 * 60e3
  assert.throws(() => box.part(1, 'a', 0, 'x'), { code: 'notFound' })
  assert.deepEqual(box.pending(1), { mine: 0, total: 0 })
})
