// A small stand-in for an Immich server, with made-up photos. It checks keys and permissions, answers in Immich's own
// format, and refuses every request that Immich would take as a change.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

const SAMPLES = path.join(import.meta.dirname, 'samples')
const read = (name, small) => fs.readFileSync(path.join(SAMPLES, small ? 'small' : '', `${name}.jpg`))
export const NAMES = ['lisbon-tram', 'sintra-pena', 'sintra-window', 'sintra-cloister', 'cordoba-arches', 'cordoba-mihrab', 'ronda-town', 'ronda-bridge']
const PLACE = { 'lisbon-tram': [38.7133, -9.1601], 'sintra-pena': [38.7876, -9.3906], 'cordoba-arches': [37.8789, -4.7794], 'ronda-town': [36.7407, -5.1664] }
export const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
export const ME = uuid(900001), OTHER = uuid(900002), ALBUM = uuid(800001)
export const ALL = ['user.read', 'asset.read', 'asset.view', 'asset.download', 'album.read']

/** `local` is the time shown by the camera, `offset` its distance from UTC in hours. */
export function photo(n, local, more = {}) {
  const { offset = 2, sample = NAMES[n % NAMES.length], ...rest } = more
  const [latitude, longitude] = PLACE[sample] ?? [null, null]
  return {
    id: uuid(n), type: 'IMAGE', ownerId: ME, originalFileName: `IMG_${String(n).padStart(4, '0')}.jpg`, originalMimeType: 'image/jpeg', localDateTime: `${local}.000Z`,
    fileCreatedAt: new Date(Date.parse(`${local}Z`) - offset * 3600e3).toISOString(), isFavorite: false, isTrashed: false, visibility: 'timeline', albums: [], sample,
    exifInfo: { latitude, longitude, fileSizeInByte: 800000 }, ...rest,
  }
}
/** Several hundred photos over the sample trip, and the cases that are easy to get wrong. */
export function library(count = 420) {
  const at = (i) => new Date(Date.UTC(2026, 4, 1, 8) + Math.floor(i * 13.4 * 86400 / count) * 1000).toISOString().slice(0, 19)
  return [
    ...Array.from({ length: count }, (_, i) => photo(i + 1, at(i), { isFavorite: i % 60 === 5, albums: i < 3 ? [ALBUM] : [] })),
    photo(1001, '2026-05-01T00:30:00', { originalFileName: 'first-minutes.jpg' }), // still 30 April in UTC
    photo(1002, '2026-05-14T23:40:00', { originalFileName: 'last-night.jpg', offset: -3 }), // already 15 May in UTC
    photo(1003, '2026-04-30T23:50:00', { originalFileName: 'evening-before.jpg', offset: -5 }), // 1 May in UTC
    photo(1004, '2026-05-05T10:00:00', { originalFileName: 'clip.mp4', type: 'VIDEO', originalMimeType: 'video/mp4' }),
    photo(1005, '2026-05-05T10:05:00', { originalFileName: 'partner.jpg', ownerId: OTHER }),
    photo(1006, '2026-05-13T18:00:00', { originalFileName: 'ronda.heic', originalMimeType: 'image/heic', sample: 'ronda-town' }),
    photo(1007, '2026-05-13T18:05:00', { originalFileName: 'deleted.jpg', isTrashed: true }),
  ]
}

export function fakeImmich({ photos = library(), keys = { 'made-up-immich-key': ALL }, fullsize = true, pageSize = Infinity } = {}) {
  const seen = [], state = { down: false, keys }
  const json = (status, body) => ({ status, type: 'application/json', bytes: Buffer.from(JSON.stringify(body)) })
  const may = (granted, need) => { if (!granted.includes(need)) throw json(403, { message: `Missing required permission: ${need}` }) }
  function answer(method, url, headers, body) {
    const { pathname, searchParams: q } = new URL(url, 'http://immich.test'), key = headers['x-api-key'], granted = state.keys[key]
    seen.push({ method, url, key })
    if (!granted) return json(401, { message: 'Invalid API key' })
    if (method === 'GET' && pathname === '/api/users/me') { may(granted, 'user.read'); return json(200, { id: ME }) }
    if (method === 'GET' && pathname === '/api/albums') { may(granted, 'album.read'); return json(200, [{ id: ALBUM, albumName: 'Best of', assetCount: photos.filter((p) => p.albums.includes(ALBUM)).length }, { id: uuid(800002), albumName: 'Empty', assetCount: 0 }]) }
    if (method === 'POST' && pathname === '/api/search/metadata') {
      may(granted, 'asset.read')
      const size = Math.min(body.size ?? 250, pageSize), page = body.page ?? 1, sign = body.order === 'asc' ? 1 : -1
      const all = photos.filter((p) => !p.isTrashed && (!body.type || p.type === body.type) && (!body.takenAfter || p.fileCreatedAt >= body.takenAfter) && (!body.takenBefore || p.fileCreatedAt <= body.takenBefore) && (body.isFavorite == null || p.isFavorite === body.isFavorite) && (!body.albumIds || body.albumIds.some((a) => p.albums.includes(a))))
        .sort((a, b) => sign * a.fileCreatedAt.localeCompare(b.fileCreatedAt))
      return json(200, { assets: { items: all.slice((page - 1) * size, page * size), nextPage: page * size < all.length ? String(page + 1) : null } })
    }
    const m = method === 'GET' && /^\/api\/assets\/([^/]+)(\/original|\/thumbnail)?$/.exec(pathname)
    if (!m) return json(404, { message: 'Not found' })
    may(granted, { undefined: 'asset.read', '/original': 'asset.download', '/thumbnail': 'asset.view' }[m[2]])
    const p = photos.find((x) => x.id === m[1])
    if (!p) return json(400, { message: 'Not found or no asset.read access' })
    if (!m[2]) return json(200, p)
    if (m[2] === '/original' && p.originalMimeType !== 'image/jpeg') return { status: 200, type: p.originalMimeType, bytes: Buffer.from('not readable here') }
    if (m[2] === '/thumbnail' && p.noPreview) return json(404, { message: 'Asset media not found' })
    const large = m[2] === '/original' || (q.get('size') === 'fullsize' && fullsize)
    return { status: 200, type: 'image/jpeg', bytes: read(p.sample, !large) }
  }
  const reply = (...args) => { try { return answer(...args) } catch (e) { if (e.status) return e; throw e } }
  return {
    photos, seen,
    state, // `down` and `keys` can be changed during a test
    /** For the unit tests, in place of the network. */
    fetch: async (url, { method = 'GET', headers = {}, body } = {}) => {
      const r = reply(method, url, headers, body && JSON.parse(body))
      return new Response(r.bytes, { status: r.status, headers: { 'content-type': r.type } })
    },
    listen: (port) => http.createServer(async (q, r) => {
      if (state.down) return q.socket.destroy()
      let text = ''
      for await (const c of q) text += c
      const a = reply(q.method, q.url, q.headers, text && JSON.parse(text))
      r.writeHead(a.status, { 'content-type': a.type, 'content-length': a.bytes.length })
      r.end(a.bytes)
    }).listen(port),
  }
}
