// Finds places by name for a poster without a trip. TREK offers plugins no search, so the words go to Photon, komoot's open
// search over OpenStreetMap. Its public server is meant for occasional use: only what someone asks for with the button is
// sent, one request a second at most for everybody, and answers are kept for a day.
const { queue } = require('./immich.js')
const { RemoteError, ask, readBytes } = require('./remote.js')

const ADDRESS = 'https://photon.komoot.io/api/'
const DAY = 24 * 3600 * 1000
const text = (v) => (typeof v === 'string' ? v.slice(0, 120) : '')

function placesBox({ fetch, clock = Date.now, turn = queue(9000, 1000) } = {}) {
  const known = new Map() // language and words -> { at, places }

  async function ask1(q, lang) {
    const u = new URL(ADDRESS), signal = AbortSignal.timeout(10000)
    u.searchParams.set('q', q); u.searchParams.set('lang', lang); u.searchParams.set('limit', '8')
    const res = await ask(u.href, { fetch, signal, headers: { accept: 'application/json', 'user-agent': 'Trip Poster plugin for TREK' } })
    if (!res.ok) { res.body?.cancel?.().catch(() => {}); throw new RemoteError([403, 429, 503].includes(res.status) ? 'refused' : 'unreachable') }
    let list
    try { list = JSON.parse((await readBytes(res, 1024 * 1024, signal)).toString('utf8'))?.features } catch (e) { throw e instanceof RemoteError ? e : new RemoteError('unreachable') }
    if (!Array.isArray(list)) throw new RemoteError('unreachable')
    const seen = new Set()
    return list.flatMap((f) => {
      const [lng, lat] = (f?.geometry?.coordinates ?? []).map(Number), p = f?.properties ?? {}
      const name = text(p.name) || [text(p.street), text(p.housenumber)].filter(Boolean).join(' ')
      if (!name || !(Math.abs(lat) <= 85) || !(Math.abs(lng) <= 180)) return []
      const where = [...new Set([p.city, p.state ?? p.county, p.country].map(text))].filter((x) => x && x !== name).join(', ')
      const same = `${name}|${where}`.toLowerCase(), e = Array.isArray(p.extent) ? p.extent.map(Number) : []
      if (seen.has(same)) return []
      seen.add(same)
      return [{ name, where, lat, lng, ...(e.length === 4 && e.every(Number.isFinite) && { extent: e }) }]
    })
  }
  return {
    async search(value, language) {
      const q = String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(), lang = language === 'fr' ? 'fr' : 'en'
      if (q.length < 2 || q.length > 100) throw new RemoteError('badRequest')
      const key = `${lang}|${q.toLowerCase()}`, fresh = () => { const k = known.get(key); return k && clock() - k.at < DAY ? k.places : null }
      if (fresh()) return fresh()
      const places = await turn(async () => fresh() ?? ask1(q, lang))
      if (!places) throw new RemoteError('busy') // the page asks again
      if (known.size > 500) known.clear()
      known.set(key, { at: clock(), places })
      return places
    },
  }
}

module.exports = { placesBox }
