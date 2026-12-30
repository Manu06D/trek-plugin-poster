// Reads the acting user's own recording from their own Dawarich. Only called from a route, with
// that user's settings; the key goes into one header and nowhere else.
const { RemoteError, ask, baseAddress, readBytes } = require('./remote.js')

const PAGE_TRACKS = 200
const PAGE_POINTS = 5000
const MAX_PAGES = 10
const MAX_BYTES = 12 * 1024 * 1024
const BUDGET_MS = 24000 // TREK gives a route 30 s

/** Accepts what people paste: a trailing slash, /api or /api/v1. */
const apiBase = (value) => baseAddress(value, /\/api(\/v1)?$/i) + '/api/v1'

async function fetchRecording({ url, key, from, to, fetch = globalThis.fetch }) {
  const base = apiBase(url)
  const signal = AbortSignal.timeout(BUDGET_MS)
  async function pages(path, query, size, pick) {
    const all = []
    for (let page = 1; ; page++) {
      const u = new URL(base + path)
      for (const [k, v] of Object.entries({ ...query, page, per_page: size })) u.searchParams.set(k, String(v))
      const res = await ask(u.href, { fetch, signal, headers: { authorization: `Bearer ${key}`, accept: 'application/json' } })
      if (res.status >= 300 && res.status < 400) throw new RemoteError('redirect')
      if (res.status === 401 || res.status === 403) throw new RemoteError('badKey')
      if (!res.ok) throw new RemoteError(res.status === 404 ? 'notDawarich' : 'unreachable')
      let data
      try { data = JSON.parse((await readBytes(res, MAX_BYTES, signal)).toString('utf8')) } catch (e) { throw e instanceof RemoteError ? e : new RemoteError('notDawarich') }
      const list = pick(data)
      if (!Array.isArray(list)) throw new RemoteError('notDawarich')
      all.push(...list)
      const total = Number(res.headers.get('x-total-pages') ?? 1)
      if (!(page < total)) return { all, truncated: false }
      if (page >= MAX_PAGES) return { all, truncated: true }
    }
  }
  const iso = (d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z')
  let tracks = null
  try {
    tracks = await pages('/tracks', { start_at: iso(from), end_at: iso(to) }, PAGE_TRACKS, (d) => d?.features)
  } catch (e) {
    // Older versions have no tracks; anything else would fail for points as well.
    if (e.code !== 'notDawarich') throw e
  }
  const runs = (tracks?.all ?? []).map(runOfFeature).filter(Boolean)
  if (runs.length) return { runs, truncated: tracks.truncated, source: 'tracks' }
  const points = await pages('/points', { start_at: Math.floor(from / 1000), end_at: Math.floor(to / 1000), order: 'asc', slim: 'true' }, PAGE_POINTS, (d) => d)
  const line = points.all.map((p) => ({ lat: Number(p.latitude), lng: Number(p.longitude), t: Number(p.timestamp) })).sort((a, b) => a.t - b.t)
  return { runs: line.length ? [{ points: line }] : [], truncated: points.truncated, source: 'points' }
}

function runOfFeature(f) {
  const line = f?.geometry?.type === 'LineString' ? f.geometry.coordinates : null
  if (!Array.isArray(line) || line.length < 2) return null
  const p = f.properties ?? {}
  const start = Date.parse(p.start_at) / 1000, end = Date.parse(p.end_at) / 1000
  const timed = Number.isFinite(start) && Number.isFinite(end)
  const points = line.map((c) => ({ lat: Number(c[1]), lng: Number(c[0]), t: null }))
  // Only the ends have a time: enough to order tracks and to see a flight between two of them.
  if (timed) { points[0].t = start; points.at(-1).t = end }
  const fast = timed && end > start && Number(p.distance) / (end - start) > 97 && Number(p.distance) > 80000
  return { mode: p.dominant_mode === 'flying' || fast ? 'flying' : p.dominant_mode ?? null, points }
}

module.exports = { apiBase, fetchRecording }
