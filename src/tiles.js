// Vector tiles read straight in the page: the frame's policy allows no worker, and drawing them
// ourselves keeps lines and names sharp at any print size.
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

const HOST = 'https://tiles.openfreemap.org'
const PARALLEL = 4 // the provider's own limit for downloads
const KEEP = 400

const WANTED = {
  water: (p) => p.class !== 'swimming_pool' && 'water',
  landcover: (p) => (GREEN.has(p.subclass) ? 'green' : { wood: 'wood', ice: 'ice', sand: 'sand' }[p.class]),
  park: () => 'park',
  landuse: (p) => p.class === 'residential' && 'urban',
  waterway: (p) => p.class === 'river' && !p.intermittent && 'river',
  boundary: (p) => !p.maritime && (p.admin_level === 2 ? (p.disputed ? 'disputed' : 'border') : p.admin_level === 4 && 'region'),
  transportation: (p) => (p.brunnel !== 'tunnel' ? ROADS[p.class] : FINE.has(p.class) && `${ROADS[p.class]}t`), // tunnels apart: only themes draw them
  building: () => 'building',
}
const ROADS = { motorway: 'road1', trunk: 'road2', primary: 'road3', secondary: 'road4', tertiary: 'road5', minor: 'road6', service: 'road7', busway: 'road7', raceway: 'road7', rail: 'rail' }
const FINE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary'])
const GREEN = new Set(['park', 'garden', 'golf_course', 'recreation_ground', 'village_green'])

export function parseTile(buffer) {
  const tile = new VectorTile(new PbfReader(new Uint8Array(buffer)))
  const shapes = {}, names = []
  for (const [name, pick] of Object.entries(WANTED)) {
    const layer = tile.layers[name]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i), kind = pick(f.properties)
      if (!kind || f.type < 2) continue
      const lines = (shapes[kind] ??= [])
      for (const ring of f.loadGeometry()) {
        const flat = new Float32Array(ring.length * 2)
        ring.forEach((p, k) => { flat[k * 2] = p.x / layer.extent; flat[k * 2 + 1] = p.y / layer.extent })
        lines.push(flat)
      }
    }
  }
  for (const source of ['place', 'water_name']) {
    const layer = tile.layers[source]
    if (!layer) continue
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i), at = f.type === 1 && f.loadGeometry()[0]?.[0]
      if (!at || at.x < 0 || at.y < 0 || at.x >= layer.extent || at.y >= layer.extent) continue
      const p = f.properties
      names.push({ x: at.x / layer.extent, y: at.y / layer.extent, kind: p.class, rank: p.rank ?? 99, p })
    }
  }
  return { shapes, names }
}

export function tileSource({ fetch = (...a) => globalThis.fetch(...a) } = {}) {
  const cache = new Map()
  let template, running = 0
  const waiting = []
  const slot = async (run) => {
    if (running >= PARALLEL) await new Promise((r) => waiting.push(r))
    running++
    try { return await run() } finally { running--; waiting.shift()?.() }
  }
  const get = async (url) => {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) })
        if (res.status === 404 || res.status === 204) return null
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res
      } catch (e) {
        if (attempt >= 2) throw e
        await new Promise((r) => setTimeout(r, 400 * 3 ** attempt))
      }
    }
  }
  const address = () => (template ??= get(`${HOST}/planet`).then((r) => r.json()).then((j) => {
    const t = j.tiles?.[0]
    if (!t?.startsWith(HOST + '/')) throw new Error('unexpected tile address')
    return t
  }).catch((e) => { template = null; throw e }))

  async function load(t) {
    const url = (await address()).replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y)
    const res = await get(url)
    const body = res && await res.arrayBuffer()
    return body?.byteLength ? parseTile(body) : { shapes: {}, names: [] }
  }
  return {
    ready: (t) => cache.get(t.id)?.tile ?? null,
    /** Loads what is missing. `wanted()` turns false once the view has moved on. */
    async load(tiles, { wanted = () => true, progress = () => {} } = {}) {
      let done = 0, failed = 0
      await Promise.all(tiles.map(async (t) => {
        try {
          // A tile asked for by an earlier view may have been given up on since: ask again.
          while (wanted() && !cache.get(t.id)?.tile) {
            let entry = cache.get(t.id)
            if (!entry) {
              entry = { tile: null }
              entry.promise = slot(async () => {
                if (!wanted()) { cache.delete(t.id); return }
                entry.tile = await load(t)
              }).catch((e) => { cache.delete(t.id); throw e })
              cache.set(t.id, entry)
            }
            await entry.promise
          }
        } catch { failed++ }
        progress(++done, tiles.length)
      }))
      const keep = new Set(tiles.map((t) => t.id))
      for (const id of cache.keys()) { if (cache.size <= KEEP) break; if (!keep.has(id)) cache.delete(id) }
      return { failed }
    },
  }
}
