// Immich as a photo source: the requests, the routes, and what must never get out.
import test from 'node:test'
import assert from 'node:assert/strict'
import immichLib from '../server/lib/immich.js'
import { ALBUM, ALL, OTHER, fakeImmich, library, photo, uuid } from './fake-immich.mjs'
import { world } from './world.mjs'

const { apiBase, immich, queue } = immichLib
const KEY = 'made-up-immich-key', URL_ = 'https://immich.test'
let n = 0
/** A new address each time: the owner of a key is remembered for a while. */
const client = (options, key = KEY) => { const fake = fakeImmich(options); return { fake, im: immich({ url: `https://immich-${++n}.test`, key, fetch: fake.fetch }) } }
async function all(im, q) {
  const photos = []
  let others = 0
  for (let page = 1; page;) { const r = await im.search({ ...q, page }); photos.push(...r.photos); others += r.others; page = r.next }
  return { photos, others }
}
const TRIP = { from: '2026-05-01', to: '2026-05-14' }

test('addresses people paste', () => {
  for (const x of ['https://i.test', 'https://i.test/', ' https://i.test/api ', 'https://i.test/api/', 'https://i.test/photos']) assert.equal(apiBase(x), 'https://i.test/api')
  assert.equal(apiBase('http://nas:2283/immich/'), 'http://nas:2283/immich/api')
  for (const x of ['', 'immich.test', 'file:///etc/passwd', 'https://a:b@i.test']) assert.throws(() => apiBase(x), { code: 'badAddress' })
})
test('trip dates are those of the place, on every page', async () => {
  const { im, fake } = client({}), { photos, others } = await all(im, TRIP), names = photos.map((p) => p.name)
  assert.equal(photos.length, 423)
  assert.equal(new Set(photos.map((p) => p.id)).size, 423)
  assert.ok(names.includes('first-minutes.jpg') && names.includes('last-night.jpg') && !names.includes('evening-before.jpg'))
  assert.ok(!names.some((x) => ['clip.mp4', 'partner.jpg', 'deleted.jpg'].includes(x)))
  assert.equal(others, 1)
  assert.ok(fake.seen.filter((s) => s.method === 'POST').length >= 3)
  assert.deepEqual(photos.map((p) => p.taken), photos.map((p) => p.taken).sort(), 'in the order of the trip')
  assert.deepEqual(photos.find((p) => p.name === 'IMG_0004.jpg'), { id: uuid(4), name: 'IMG_0004.jpg', taken: photos.find((p) => p.name === 'IMG_0004.jpg').taken, lat: 37.8789, lng: -4.7794, favorite: false })
})
test('far time zones: a day in Auckland or Honolulu keeps its own photos', async () => {
  const { im } = client({ photos: [photo(1, '2026-05-01T00:05:00', { offset: 13 }), photo(2, '2026-05-01T23:55:00', { offset: -10 }), photo(3, '2026-05-02T00:05:00', { offset: 13 }), photo(4, '2026-04-30T23:55:00', { offset: -10 })] })
  assert.deepEqual((await all(im, { from: '2026-05-01', to: '2026-05-01' })).photos.map((p) => p.id).sort(), [uuid(1), uuid(2)])
})
test('album, favourites, no dates, no photo', async () => {
  const { im } = client({})
  assert.deepEqual(await im.albums(), [{ id: ALBUM, name: 'Best of', count: 3 }], 'empty albums are left out')
  assert.equal((await all(im, { album: ALBUM })).photos.length, 3)
  const fav = await all(im, { ...TRIP, favorite: true })
  assert.ok(fav.photos.length === 7 && fav.photos.every((p) => p.favorite))
  assert.equal((await im.search({})).photos[0].name, 'last-night.jpg', 'newest first')
  assert.deepEqual(await im.search({ from: '2020-01-01', to: '2020-01-02' }), { photos: [], others: 0, next: null })
  assert.deepEqual(await client({ photos: [] }).im.albums(), [])
})
test('small pictures come together, a missing one does not hide the others', async () => {
  const { im } = client({}), out = await im.thumbs([uuid(1), uuid(2), uuid(777)])
  assert.match(out[uuid(1)], /^data:image\/jpeg;base64,/)
  assert.equal(out[uuid(777)], null)
  await assert.rejects(im.thumbs(Array.from({ length: 25 }, (_, i) => uuid(i))), { code: 'badRequest' })
  await assert.rejects(im.thumbs([]), { code: 'badRequest' })
})
test('large pictures: original, converted HEIC, and the preview as the way out', async () => {
  const kind = async (options, id, large, key) => (await client(options, key).im.image(uuid(id), large)).kind
  assert.equal(await kind({}, 1, true), 'original')
  assert.equal(await kind({}, 1, false), 'preview')
  assert.equal(await kind({}, 1006, true), 'full')
  assert.equal(await kind({ keys: { small: ALL.filter((x) => x !== 'asset.download') } }, 1, true, 'small'), 'preview')
  assert.equal(await kind({ photos: [photo(1, '2026-05-01T10:00:00', { exifInfo: { fileSizeInByte: 90e6 } })] }, 1, true), 'full', 'too heavy: converted')
  assert.equal(await kind({ photos: [photo(1, '2026-05-01T10:00:00', { noPreview: true })] }, 1, false), 'original', 'just uploaded: no preview yet')
  await assert.rejects(kind({ photos: [photo(1, '2026-05-01T10:00:00', { noPreview: true, originalMimeType: 'image/heic' })] }, 1, true), { code: 'notShown' })
})
test('only the user\'s own photos, never a video or a deleted one', async () => {
  const { im } = client({})
  for (const id of [1004, 1005, 1007, 5555]) await assert.rejects(im.image(uuid(id), true), { code: 'gone' })
  assert.equal(library().find((p) => p.id === uuid(1005)).ownerId, OTHER)
})
test('an id is an id, nothing that could lead elsewhere', async () => {
  const { im, fake } = client({})
  for (const bad of ['../users/me', `${uuid(1)}/../../albums`, `${uuid(1)}?x=1`, 'http://169.254.169.254/', '', undefined, 7, `${uuid(1)}\n`, [uuid(1)]]) {
    await assert.rejects(im.image(bad, true), { code: 'badRequest' })
    await assert.rejects(im.thumbs([bad]), { code: 'badRequest' })
  }
  for (const q of [{ album: '../x' }, { from: '2026-02-31' }, { from: 'yesterday' }, { page: 0 }, { page: NaN }]) await assert.rejects(im.search(q), { code: 'badRequest' })
  assert.equal(fake.seen.length, 0, 'nothing was asked')
})
test('each failure has its own name', async () => {
  const code = async (im) => im.search({}).then(() => 'ok', (e) => e.code)
  const answers = (status, body = '{}', headers = {}) => immich({ url: `https://immich-${++n}.test`, key: 'k', fetch: async () => new Response(body, { status, headers }) })
  const throws = (e) => immich({ url: `https://immich-${++n}.test`, key: 'k', fetch: async () => { throw e } })
  assert.equal(await code(client({}, 'other').im), 'badKey')
  assert.equal(await code(client({ keys: { poor: ['asset.read'] } }, 'poor').im), 'noPermission')
  assert.equal(await code(answers(302, null, { location: 'http://169.254.169.254/' })), 'redirect')
  assert.equal(await code(answers(200, '<html>')), 'notImmich')
  assert.equal(await code(answers(404)), 'notImmich')
  assert.equal(await code(answers(502)), 'unreachable')
  assert.equal(await code(throws(new Error('fetch failed'))), 'unreachable')
})
test('only reads: one GET or the search, nothing else is ever sent', async () => {
  const { im, fake } = client({})
  await all(im, TRIP); await im.albums(); await im.thumbs([uuid(1)]); await im.image(uuid(1), true)
  assert.ok(fake.seen.every((s) => s.method === 'GET' || (s.method === 'POST' && s.url.endsWith('/api/search/metadata'))))
})
test('large pictures wait for each other, and not for ever', async () => {
  const one = queue(300, 0)
  let open, busy = 0, most = 0
  const work = async () => { most = Math.max(most, ++busy); await new Promise((r) => setTimeout(r, 5)); busy--; return true }
  assert.deepEqual(await Promise.all([one(work), one(work), one(work)]), [true, true, true])
  assert.equal(most, 1)
  const stuck = one(() => new Promise((r) => { open = r }))
  assert.equal(await one(work), null)
  open('done')
  assert.equal(await stuck, 'done')
  assert.equal(await one(work), true)
  await assert.rejects(one(async () => { throw new Error('x') }))
  assert.equal(await one(work), true, 'a failure frees the way')
})

test('through the routes: own settings only, and the key stays on the server', async () => {
  const { as, logs } = await world(), fake = fakeImmich({}), real = globalThis.fetch
  const me = as(1, { immich_url: URL_, immich_key: KEY }), other = as(2)
  globalThis.fetch = fake.fetch
  try {
    const out = [await me('GET', '/immich/search', TRIP), await me('GET', '/immich/albums'), await me('GET', '/immich/thumbs', { ids: `${uuid(1)},${uuid(2)}` }), await me('GET', '/immich/image', { id: uuid(1), large: 1 }), await me('GET', '/trip', { trip: 1 })]
    assert.ok(out.every((r) => r.ok))
    assert.equal(out[3].kind, 'original')
    fake.seen.length = 0
    for (const [path, input] of [['search', TRIP], ['albums', {}], ['thumbs', { ids: uuid(1) }], ['image', { id: uuid(1) }]]) {
      const r = await other('GET', `/immich/${path}`, input)
      assert.equal(r.error, 'immich.notSetUp', path); out.push(r)
    }
    assert.equal(fake.seen.length, 0, 'the other member reached nothing')
    assert.equal((await me('GET', '/immich/image', { id: '../users/me' })).error, 'immich.badRequest')
    globalThis.fetch = async (url, init) => { throw new Error(`boom ${url} ${JSON.stringify(init.headers)}`) }
    out.push(await me('GET', '/immich/search', TRIP), await me('GET', '/immich/image', { id: uuid(1) }))
    assert.equal(out.at(-1).error, 'immich.unreachable')
    assert.ok(!JSON.stringify([out, logs]).includes(KEY) && !JSON.stringify([out, logs]).includes('immich.test'))
  } finally { globalThis.fetch = real }
})
