const { randomUUID } = require('node:crypto')
const { definePlugin } = require('trek-plugin-sdk')
const { fetchRecording } = require('./lib/dawarich.js')
const { exportsBox } = require('./lib/exports.js')
const { immich, queue } = require('./lib/immich.js')
const { RemoteError } = require('./lib/remote.js')
const { tripSteps, tripTracks } = require('./lib/steps.js')
const { StoreError, migrate, store } = require('./lib/store.js')
const { placesBox } = require('./lib/places.js')
const { normaliseTrack } = require('./lib/track.js')
const { uploadsBox } = require('./lib/uploads.js')

const pdfs = exportsBox()
const uploads = uploadsBox()
const oneImage = queue()
const places = placesBox()
const HOUR = 3600 * 1000
const FORMATS = ['a4', 'a3', '30x40', '40x50', '50x70']
// SVG can carry script and no camera makes one; HEIC is listed so the page can say why it fails.
const PICTURE = /^image\/(jpeg|png|webp|gif|avif|heic|heif)$/i

const id = (value) => {
  const n = Number(value)
  if (!Number.isInteger(n) || n < 1) throw new StoreError(400, 'badRequest')
  return n
}
/** The number of a trip, or the negative one of a poster without a trip. */
const tripOrFree = (value) => (Number.isInteger(Number(value)) && Number(value) < 0 && Number(value) > -(2 ** 31) ? Number(value) : id(value))
const DATE = /^\d{4}-\d{2}-\d{2}$/
const isDate = (v) => typeof v === 'string' && DATE.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`))
const nameOf = (value) => { const s = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200); if (!s) throw new StoreError(400, 'badRequest'); return s }
function checkFree(doc) {
  const f = doc?.free, at = (v) => v == null || isDate(v)
  if (!f || typeof f !== 'object' || typeof f.name !== 'string' || f.name.length > 200 || !Array.isArray(f.steps) || f.steps.length > 200 || !at(f.start) || !at(f.end)) throw new StoreError(400, 'badRequest')
}
/** TREK answers only if the signed-in user can see the trip, so this is the access check. */
async function openTrip(ctx, tripId) {
  let trip
  try { trip = await ctx.trips.getById(tripId) } catch (e) {
    if (/RESOURCE_FORBIDDEN|no access|not found/i.test(`${e?.code} ${e?.message}`)) throw new StoreError(403, 'forbidden')
    throw e
  }
  if (!trip) throw new StoreError(403, 'forbidden')
  return trip
}

/** The trip, or the user's own poster without one. Either way, whoever may not open it gets no further. */
async function open(ctx, { user, db }, n) {
  if (n > 0) return openTrip(ctx, n)
  const poster = await db.load(user, n)
  if (!poster) throw new StoreError(403, 'forbidden')
  return { title: poster.doc.free?.name ?? '', start_date: poster.doc.free?.start ?? null, end_date: poster.doc.free?.end ?? null, poster }
}

const reply = (status, body) => ({ status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, body: JSON.stringify(body) })

function route(method, path, handler) {
  return {
    method, path, auth: true,
    async handler(req, ctx) {
      try {
        const out = await handler({ user: id(req.user?.id), query: req.query ?? {}, body: req.body ?? {}, db: store(ctx) }, ctx)
        return out?.status ? out : reply(200, { ok: true, ...out })
      } catch (e) {
        // Status 200 with ok:false: TREK's bridge hands the page a bare status for anything else.
        if (e instanceof StoreError || e instanceof RemoteError) return reply(200, { ok: false, error: e.code })
        const busy = /rate limit/i.test(String(e?.message))
        if (!busy) ctx.log.error(`${method} ${path}: ${String(e?.message).slice(0, 200)}`)
        return reply(200, { ok: false, error: busy ? 'busy' : 'failed' })
      }
    },
  }
}

/** A route on the acting user's own Immich: TREK only ever returns that user's settings. */
const immichRoute = (method, path, handler) => route(method, path, async (input, ctx) => {
  const [url, key] = await Promise.all([ctx.settings.get('immich_url'), ctx.settings.get('immich_key')])
  try {
    if (!url || !key) throw new RemoteError('notSetUp')
    return await handler(immich({ url, key }), input)
  } catch (e) { throw e instanceof RemoteError && e.code !== 'busy' ? new RemoteError(`immich.${e.code}`) : e }
})

const usedAssets = (doc) => new Set([...(doc?.photos ?? []).map((p) => p.src?.asset), doc?.route?.recorded?.asset].filter(Boolean))

const routes = [
  route('GET', '/trips', async ({ user, db }, ctx) => {
    const [trips, posters, free, frame] = await Promise.all([ctx.trips.listMine(), db.list(user), db.listFree(user), db.frame(user)])
    const made = new Map(posters.map((p) => [p.trip, p.updated]))
    const seen = new Set(trips.map((t) => Number(t.id)))
    return {
      trips: trips.map((t) => ({ id: Number(t.id), title: t.title ?? '', start: t.start_date ?? null, end: t.end_date ?? null, places: t.place_count ?? null, poster: made.get(Number(t.id)) ?? null })),
      orphans: posters.filter((p) => !seen.has(p.trip)).length,
      free, frame, // the posters without a trip, and how photos start in a new one
    }
  }),

  // Posters of trips that were deleted or that the user left: nobody can open them any more.
  route('POST', '/orphans/delete', async ({ user, db }, ctx) => {
    const seen = new Set((await ctx.trips.listMine()).map((t) => Number(t.id)))
    for (const p of await db.list(user)) if (!seen.has(p.trip)) await db.reset(user, p.trip)
  }),

  // Posters without a trip. Saving, photos, export and the rest go through the same routes as for a trip.
  route('POST', '/free', async ({ user, body, db }) => {
    if (body.doc?.v !== 1) throw new StoreError(400, 'badRequest')
    checkFree(body.doc)
    return { id: await db.addFree(user, body.doc, new Date().toISOString()) }
  }),
  route('POST', '/free/rename', async ({ user, body, db }) => {
    const n = tripOrFree(body.id)
    if (n > 0) throw new StoreError(400, 'badRequest')
    return { rev: await db.renameFree(user, n, nameOf(body.name), new Date().toISOString()) }
  }),
  route('GET', '/places', async ({ query }) => {
    try { return { places: await places.search(query.q, query.lang) } } catch (e) { throw e instanceof RemoteError && e.code !== 'busy' ? new RemoteError(`search.${e.code}`) : e }
  }),

  route('GET', '/trip', async ({ user, query, db }, ctx) => {
    const tripId = tripOrFree(query.trip)
    const trip = await open(ctx, { user, db }, tripId)
    if (tripId < 0) {
      const [frame, url, key] = await Promise.all([db.frame(user), ctx.settings.get('dawarich_url'), ctx.settings.get('dawarich_key')])
      await db.tidy(user, tripId, usedAssets(trip.poster.doc), new Date(Date.now() - 24 * HOUR).toISOString())
      return { trip: { id: tripId, title: trip.title, description: '', start: trip.start_date, end: trip.end_date }, steps: [], skipped: 0, filesError: false, files: [], gpx: 0, dawarich: Boolean(url && key), frame, poster: trip.poster }
    }
    const [days, places, reservations, files, poster, frame, url, key] = await Promise.all([
      ctx.trips.getDays(tripId), ctx.trips.getPlaces(tripId), ctx.trips.getReservations(tripId).catch(() => []), // only to suggest an icon
      ctx.files.list(tripId).catch(() => null), db.load(user, tripId), db.frame(user),
      ctx.settings.get('dawarich_url'), ctx.settings.get('dawarich_key'),
    ])
    if (poster) await db.tidy(user, tripId, usedAssets(poster.doc), new Date(Date.now() - 24 * HOUR).toISOString())
    return {
      trip: { id: tripId, title: trip.title ?? '', description: trip.description ?? '', start: trip.start_date ?? null, end: trip.end_date ?? null },
      ...tripSteps(days, places, reservations),
      filesError: files === null,
      files: (files ?? []).filter((f) => PICTURE.test(f.mime_type ?? f.mimetype ?? '')).map((f) => ({
        id: Number(f.id), name: f.original_name ?? f.name ?? '', size: f.file_size ?? f.size ?? null, created: f.created_at ?? null,
        places: [f.place_id, ...(f.linked_place_ids ?? [])].filter((x) => x != null).map(String),
      })),
      gpx: tripTracks(places).length,
      dawarich: Boolean(url && key), // whether it is set up, never what is in it
      frame, // for a new poster
      poster,
    }
  }),

  route('POST', '/poster', async ({ user, body, db }, ctx) => {
    const tripId = tripOrFree(body.trip)
    await open(ctx, { user, db }, tripId)
    if (body.doc?.v !== 1 || !Number.isInteger(body.rev) || body.rev < 0) throw new StoreError(400, 'badRequest')
    if (tripId < 0) checkFree(body.doc)
    const rev = await db.save(user, tripId, body.doc, body.rev, new Date().toISOString())
    if (body.prefer === true) await db.saveFrame(user, body.doc.frame)
    return { rev }
  }),

  route('POST', '/poster/reset', async ({ user, body, db }, ctx) => {
    const tripId = tripOrFree(body.trip)
    await open(ctx, { user, db }, tripId)
    await db.reset(user, tripId)
  }),

  route('GET', '/file', async ({ query }, ctx) => {
    const tripId = id(query.trip)
    await openTrip(ctx, tripId)
    let file
    try { file = await ctx.files.getContent(tripId, id(query.file)) } catch (e) {
      if (/rate limit/i.test(String(e?.message))) throw e
      throw new StoreError(404, /too large|10 ?MB|exceed/i.test(String(e?.message)) ? 'fileTooBig' : 'fileGone')
    }
    if (!PICTURE.test(file.mimetype)) throw new StoreError(400, 'notPicture')
    return { type: file.mimetype, data: file.content_base64 }
  }),

  route('POST', '/asset', async ({ user, body, db }, ctx) => {
    const tripId = tripOrFree(body.trip)
    await open(ctx, { user, db }, tripId)
    const asset = randomUUID()
    const before = uploads.pending(user)
    uploads.begin(user, tripId, asset, { kind: body.kind, meta: { name: String(body.name ?? '').slice(0, 200) }, parts: body.parts, size: body.size })
    try { await db.room(user, body.size, before) } catch (e) { uploads.drop(user, asset); throw e }
    return { id: asset }
  }),
  route('POST', '/asset/part', async ({ user, body }) => { uploads.part(user, String(body.id), body.seq, body.data) }),
  route('POST', '/asset/done', async ({ user, body, db }) => {
    const key = String(body.id)
    // Asked twice when the first answer got lost on its way.
    if (!uploads.has(user, key)) { await db.asset(user, key); return }
    const e = uploads.whole(user, key)
    // A poster without a trip deleted meanwhile: nothing would ever remove this photo.
    if (e.trip < 0 && !(await db.load(user, e.trip))) { uploads.drop(user, key); throw new StoreError(403, 'forbidden') }
    await db.add(user, e.trip, { ...e, id: key }, new Date().toISOString())
    uploads.drop(user, key)
  }),
  // Photos of an addition that was cancelled. One that the saved poster shows stays.
  route('POST', '/asset/delete', async ({ user, body, db }) => {
    const ids = body.ids, tripId = tripOrFree(body.trip)
    if (!Array.isArray(ids) || ids.length > 200 || ids.some((x) => typeof x !== 'string')) throw new StoreError(400, 'badRequest')
    for (const x of ids) uploads.drop(user, x)
    const used = usedAssets((await db.load(user, tripId))?.doc)
    await db.drop(user, ids.filter((x) => !used.has(x)))
  }),
  route('GET', '/asset', async ({ user, query, db }, ctx) => {
    const { trip } = await db.asset(user, String(query.id))
    await open(ctx, { user, db }, trip)
    return { data: await db.assetData(user, String(query.id)) }
  }),

  route('GET', '/recorded', async ({ user, query, db }, ctx) => {
    const tripId = tripOrFree(query.trip)
    const trip = await open(ctx, { user, db }, tripId)
    if (query.source === 'trip') {
      if (tripId < 0) throw new StoreError(400, 'badRequest')
      const lines = normaliseTrack(tripTracks(await ctx.trips.getPlaces(tripId)).map((points) => ({ points })))
      return { lines, source: 'trip', truncated: false }
    }
    const [url, key] = await Promise.all([ctx.settings.get('dawarich_url'), ctx.settings.get('dawarich_key')])
    if (!url || !key) throw new RemoteError('notSetUp')
    const from = Date.parse(`${trip.start_date}T00:00:00Z`), to = Math.min(Date.parse(`${trip.end_date ?? trip.start_date}T23:59:59Z`), Date.now())
    if (!Number.isFinite(from) || !Number.isFinite(to)) throw new RemoteError('noDates')
    if (to <= from) throw new RemoteError('notStarted')
    const { runs, truncated, source } = await fetchRecording({ url, key, from: new Date(from), to: new Date(to) })
    return { lines: normaliseTrack(runs), truncated, source }
  }),

  immichRoute('GET', '/immich/search', (im, { query: q }) => im.search({ from: q.from, to: q.to, album: q.album, favorite: q.favorite === '1', page: Number(q.page ?? 1) })),
  immichRoute('GET', '/immich/albums', async (im) => ({ albums: await im.albums() })),
  immichRoute('GET', '/immich/thumbs', async (im, { query }) => ({ thumbs: await im.thumbs(String(query.ids ?? '').split(',')) })),
  immichRoute('GET', '/immich/image', async (im, { query }) => {
    const out = await oneImage(() => im.image(query.id, query.large === '1'))
    if (!out) throw new RemoteError('busy') // the page asks again
    return out
  }),

  route('POST', '/export', async ({ user, body, db }, ctx) => {
    const tripId = tripOrFree(body.trip)
    await open(ctx, { user, db }, tripId)
    const key = randomUUID()
    pdfs.begin(user, tripId, key, body.parts, body.size)
    return { id: key }
  }),
  route('POST', '/export/part', async ({ user, body }) => { pdfs.part(user, String(body.id), body.seq, body.data) }),
  route('POST', '/export/done', async ({ user, body }) => { pdfs.finish(user, String(body.id)) }),

  // The browser names the download after the last part of the address, hence one route per format.
  ...FORMATS.map((format) => ({
    method: 'GET', path: `/export/trip-poster-${format}.pdf`, auth: true,
    async handler(req, ctx) {
      try {
        const user = id(req.user?.id), e = pdfs.take(user, String(req.query?.id))
        await open(ctx, { user, db: store(ctx) }, e.trip)
        return { status: 200, headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store' }, body: e.body }
      } catch {
        return { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'This poster file has expired. Export it again from Trip Poster.' }
      }
    },
  })),
]

module.exports = definePlugin({
  async onLoad(ctx) { await migrate(ctx.db) },
  async onUnload() { pdfs.clear(); uploads.clear() },
  routes,
  async deleteUserData({ userId }, ctx) { await store(ctx).deleteUser(userId) },
  async exportUserData({ userId }, ctx) { return store(ctx).exportUser(userId) },
})
