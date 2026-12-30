// Reads the acting user's own photos from their own Immich, versions 2 to 4. Only GET requests and
// the search, which Immich serves as a POST: nothing here can change or delete a photo. The key goes
// into one header and nowhere else.
const { createHash } = require('node:crypto')
const { RemoteError, ask, baseAddress, readBytes } = require('./remote.js')

const MB = 1024 * 1024
const PAGE = 200
const MAX_THUMBS = 24
const MAX_IMAGE = 12 * MB // read in memory, several copies of it: TREK stops a plugin above 300 MB
const HOUR = 3600 * 1000
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const SHOWN = /^image\/(jpeg|png|webp|avif|gif)$/i // what every current browser reads

/** Accepts what people paste: a trailing slash, /api, or the address of the photos page. */
const apiBase = (value) => baseAddress(value, /\/(api|photos)$/i) + '/api'

/** The only thing from the page that ends up in a path, so it must be an id and nothing else. */
function assetId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new RemoteError('badRequest')
  return value.toLowerCase()
}
function day(value) {
  if (value == null || value === '') return null
  const at = DATE.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN
  if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== value) throw new RemoteError('badRequest')
  return at
}

const people = new Map() // hash of address and key -> { id, at }

function immich({ url, key, fetch }) {
  const base = apiBase(url)
  const who = createHash('sha256').update(`${base}\n${key}`).digest('hex')

  async function send(path, { query = {}, body, accept = 'application/json', ms = 20000 } = {}) {
    const u = new URL(base + path)
    for (const [k, v] of Object.entries(query)) if (v != null) u.searchParams.set(k, String(v))
    const signal = AbortSignal.timeout(ms)
    const res = await ask(u.href, { fetch, signal, method: body ? 'POST' : 'GET', headers: { 'x-api-key': key, accept, ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) })
    if (res.ok) return { res, signal }
    res.body?.cancel?.().catch(() => {})
    if (res.status >= 300 && res.status < 400) throw new RemoteError('redirect')
    if (res.status === 401) throw new RemoteError('badKey')
    if (res.status === 403) throw new RemoteError('noPermission')
    if (res.status === 404 || res.status === 400) throw new RemoteError('gone')
    throw new RemoteError('unreachable')
  }
  async function json(path, options) {
    let out
    try {
      const { res, signal } = await send(path, options)
      out = JSON.parse((await readBytes(res, 12 * MB, signal)).toString('utf8'))
    } catch (e) {
      if (e instanceof SyntaxError || e.code === 'gone') throw new RemoteError('notImmich')
      throw e
    }
    return out
  }
  async function picture(path, query, max, ms) {
    const { res, signal } = await send(path, { query, accept: 'image/*', ms })
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    if (!SHOWN.test(type)) { res.body?.cancel?.().catch(() => {}); throw new RemoteError('notShown') }
    return { type, bytes: await readBytes(res, max, signal) }
  }
  /** Searches also return partners' photos; comparing the owner keeps to the user's own library. */
  async function me() {
    const known = people.get(who)
    if (known && Date.now() - known.at < HOUR / 6) return known.id
    const { id } = (await json('/users/me')) ?? {}
    if (!UUID.test(id)) throw new RemoteError('notImmich')
    if (people.size > 500) people.clear()
    people.set(who, { id, at: Date.now() })
    return id
  }

  return {
    /** One page of photos. Dates are those of the place where the photo was taken, both included. */
    async search({ from, to, album, favorite, page = 1 }) {
      const start = day(from), end = day(to)
      if (!Number.isInteger(page) || page < 1 || page > 5000) throw new RemoteError('badRequest')
      const body = { type: 'IMAGE', withExif: true, size: PAGE, page, order: start != null || end != null || album ? 'asc' : 'desc' }
      if (album) body.albumIds = [assetId(album)]
      else body.visibility = 'timeline'
      if (favorite) body.isFavorite = true
      // Immich compares in UTC. Local time runs from UTC-12 to UTC+14, so ask wider, then keep the local days.
      if (start != null) body.takenAfter = new Date(start - 14 * HOUR).toISOString()
      if (end != null) body.takenBefore = new Date(end + 36 * HOUR).toISOString()
      const [owner, found] = await Promise.all([me(), json('/search/metadata', { body })])
      const list = found?.assets?.items
      if (!Array.isArray(list)) throw new RemoteError('notImmich')
      let others = 0
      const photos = []
      for (const a of list) {
        if (a?.type !== 'IMAGE' || a.isTrashed || !UUID.test(a.id)) continue
        const taken = String(a.localDateTime ?? a.fileCreatedAt ?? '').slice(0, 19), date = taken.slice(0, 10)
        if ((from && date < from) || (to && date > to)) continue
        if (a.ownerId !== owner) { others++; continue }
        const { latitude, longitude } = a.exifInfo ?? {}
        const placed = Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude || longitude) && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
        photos.push({ id: a.id, name: String(a.originalFileName ?? '').slice(0, 200), taken: DATE.test(date) ? taken : null, lat: placed ? latitude : null, lng: placed ? longitude : null, favorite: a.isFavorite === true })
      }
      const next = Number(found.assets.nextPage)
      return { photos, others, next: Number.isInteger(next) && next > page ? next : null }
    },

    async albums() {
      // Version 2 lists the shared ones apart; later versions give them all at once.
      const [all, shared] = await Promise.all([json('/albums'), json('/albums', { query: { shared: true } }).catch(() => [])])
      if (!Array.isArray(all)) throw new RemoteError('notImmich')
      const seen = new Map()
      for (const a of [...all, ...(Array.isArray(shared) ? shared : [])]) {
        if (UUID.test(a?.id) && a.assetCount > 0) seen.set(a.id, { id: a.id, name: String(a.albumName ?? '').slice(0, 200), count: a.assetCount, end: a.endDate ?? '' })
      }
      return [...seen.values()].sort((a, b) => String(b.end).localeCompare(String(a.end))).map(({ end, ...a }) => a)
    },

    /** Small pictures for the grid, several at a time: { id: data address, or null }. */
    async thumbs(ids) {
      const list = [...new Set(ids.map(assetId))]
      if (!list.length || list.length > MAX_THUMBS) throw new RemoteError('badRequest')
      const out = {}
      let next = 0, stop = null
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (next < list.length && !stop) {
          const id = list[next++]
          try {
            const { type, bytes } = await picture(`/assets/${id}/thumbnail`, { size: 'thumbnail' }, MB, 12000)
            out[id] = `data:${type};base64,${bytes.toString('base64')}`
          } catch (e) {
            out[id] = null
            if (!['gone', 'notShown', 'tooBig', 'redirect'].includes(e.code)) stop = e
          }
        }
      }))
      if (stop) throw stop
      return out
    },

    /**
     * A picture good enough for print. `large` asks for the original, or for Immich's full-size
     * conversion when a browser cannot read the original (HEIC, RAW); the preview is the way out.
     */
    async image(value, large) {
      const id = assetId(value)
      let asset
      const owner = await me()
      try { asset = await json(`/assets/${id}`, { ms: 6000 }) } catch (e) { throw e.code === 'notImmich' ? new RemoteError('gone') : e }
      if (asset?.type !== 'IMAGE' || asset.ownerId !== owner || asset.isTrashed) throw new RemoteError('gone')
      const edited = asset.isEdited === true ? { edited: true } : {} // cropped or turned in Immich 3 and later
      const preview = ['preview', `/assets/${id}/thumbnail`, { size: 'preview', ...edited }]
      const best = SHOWN.test(asset.originalMimeType ?? '') && !(asset.exifInfo?.fileSizeInByte > MAX_IMAGE)
        ? ['original', `/assets/${id}/original`, edited] : ['full', `/assets/${id}/thumbnail`, { size: 'fullsize', ...edited }]
      const ways = large ? [best, preview] : [preview, best] // Immich may not have made its preview yet
      for (const [i, [kind, path, query]] of ways.entries()) {
        try {
          const { type, bytes } = await picture(path, query, MAX_IMAGE, kind === 'preview' ? 10000 : 15000)
          return { kind, type, data: bytes.toString('base64') }
        } catch (e) {
          // No such version, no permission to download, too heavy or too slow: the other one may still work.
          if (i || ['badKey', 'hostNotAllowed', 'privateBlocked'].includes(e.code)) throw e.code === 'gone' ? new RemoteError('notShown') : e
        }
      }
    },
  }
}

/** One large picture at a time, whoever asks, with a pause in which TREK takes over the last one. */
function queue(waitMs = 6000, restMs = 250) {
  let last = Promise.resolve(), waiting = 0
  return async (run) => {
    if (waiting >= 6) return null
    waiting++
    const before = last
    let free
    last = new Promise((r) => { free = r })
    let timer
    const mine = await Promise.race([before.then(() => true), new Promise((r) => { timer = setTimeout(r, waitMs, false) })])
    clearTimeout(timer)
    waiting--
    if (!mine) { before.then(free); return null }
    try { return await run() } finally { setTimeout(free, restMs) }
  }
}

module.exports = { MAX_THUMBS, apiBase, immich, queue }
