// Writes dev-fixtures.json: a made-up trip with the sample photos, for `npm run dev`, the browser tests and the screenshots.
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.join(import.meta.dirname, '..')
export const SAMPLES = path.join(ROOT, 'test/samples')
export const FAKE_DAWARICH = 4395
export const FAKE_IMMICH = 4396

const PLACES = [
  // name, lat, lng, day
  ['Porto', 41.1456, -8.611, 1], ['Coimbra', 40.2076, -8.4256, 3], ['Lisboa', 38.7133, -9.1601, 5], ['Sintra', 38.7876, -9.3906, 6],
  ['Évora', 38.5725, -7.9071, 7], ['Sevilla', 37.3861, -5.9926, 8], ['Córdoba', 37.8789, -4.7794, 10], ['Granada', 37.1761, -3.5881, 11], ['Ronda', 36.7407, -5.1664, 13],
]
const date = (day) => `2026-05-${String(day).padStart(2, '0')}`

/** A drive that wanders like a real recording. Made up: these are not anybody's movements. */
export function madeUpTracks() {
  const wobble = (i, k) => Math.sin(i * .19 + k) * .035 + Math.sin(i * .047 + k * 3) * .06
  return PLACES.slice(1).map(([, lat, lng, day], k) => {
    const [, lat0, lng0] = PLACES[k], n = 220
    return Array.from({ length: n + 1 }, (_, i) => {
      const f = i / n, fade = Math.sin(Math.PI * f)
      return { lat: lat0 + (lat - lat0) * f + wobble(i, k) * fade, lng: lng0 + (lng - lng0) * f + wobble(i + 40, k + 1) * fade, t: Date.parse(`${date(day)}T08:00:00Z`) / 1000 + i * 45 }
    })
  })
}
export const gpx = () => `<?xml version="1.0"?><gpx version="1.1" creator="made-up" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Made-up drive</name>${madeUpTracks().map((s) => `<trkseg>${s.map((p) => `<trkpt lat="${p.lat.toFixed(5)}" lon="${p.lng.toFixed(5)}"><time>${new Date(p.t * 1000).toISOString()}</time></trkpt>`).join('')}</trkseg>`).join('')}</trk></gpx>`
/** What Dawarich answers on /api/v1/tracks, plus a flight home. */
export const dawarichTracks = () => ({
  type: 'FeatureCollection',
  features: [...madeUpTracks().map((s, i) => ({ mode: 'driving', id: i + 1, s })), { mode: 'flying', id: 99, s: [{ lat: 36.675, lng: -4.499, t: Date.parse(`${date(14)}T09:00:00Z`) / 1000 }, { lat: 39.1, lng: -6.2, t: 0 }, { lat: 41.242, lng: -8.679, t: Date.parse(`${date(14)}T10:15:00Z`) / 1000 }] }]
    .map(({ mode, id, s }) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: s.map((p) => [p.lng, p.lat]) }, properties: { id, dominant_mode: mode, start_at: new Date(s[0].t * 1000).toISOString(), end_at: new Date(s.at(-1).t * 1000).toISOString() } })),
})

/** `copies`: more trips like the first, without files except for the ninth and the twenty-first, so that tests can run side by side. */
export function fixtures(copies = 0) {
  const all = base(copies)
  all.trips[3] = sicily()
  all.trips[4] = crossing()
  return all
}
/** Made up: by plane, train, boat and car, as TREK keeps it. */
function crossing() {
  const stops = [['Paris', 48.8566, 2.3522, 1], ['Roma', 41.9028, 12.4964, 1], ['Napoli', 40.8518, 14.2681, 3], ['Palermo', 38.1157, 13.3615, 5], ['Catania', 37.5023, 15.0873, 6], ['Athína', 37.9838, 23.7275, 8]]
  const day = (d) => `2026-06-${String(d).padStart(2, '0')}`, places = stops.map(([name, lat, lng], i) => ({ id: 401 + i, trip_id: 4, name, lat, lng }))
  const booking = (id, type, from, to, ...ends) => ({ id, trip_id: 4, type, status: 'confirmed', day_id: 4100 + from, end_day_id: 4100 + to, endpoints: ends.map(([lat, lng], i) => ({ id: id * 10 + i, reservation_id: id, role: ['from', 'to'][i], sequence: i, lat, lng })) })
  return {
    members: [1], data: { id: 4, user_id: 1, title: 'Mare Nostrum', start_date: day(1), end_date: day(8), currency: 'EUR', owner_username: 'camille' }, places, files: [],
    reservations: [booking(1, 'flight', 1, 1, [49.0097, 2.5479], [41.8003, 12.2389]), booking(2, 'train', 3, 3, [41.901, 12.502], [40.853, 14.272]), booking(3, 'ferry', 4, 5, [40.84, 14.262], [38.128, 13.367]), booking(4, 'flight', 8, 8, [37.4668, 15.0664], [37.9356, 23.9484])],
    days: Array.from({ length: 8 }, (_, d) => ({ id: 4101 + d, trip_id: 4, day_number: d + 1, date: day(d + 1), default_transport_mode: d === 5 ? 'driving' : null, notes_items: [], assignments: stops.flatMap(([, , , on], i) => (on === d + 1 ? [{ id: 4000 + i, day_id: 4101 + d, order_index: i, place: places[i] }] : [])) })),
  }
}
/** A made-up week around Sicily. */
function sicily() {
  const stops = [['Palermo', 38.1157, 13.3615, 3], ['Cefalù', 38.0386, 14.0228, 4], ['Catania', 37.5023, 15.0873, 5], ['Siracusa', 37.0633, 15.2927, 6], ['Agrigento', 37.3111, 13.5766, 7]]
  const day = (d) => `2026-04-${String(d).padStart(2, '0')}`, places = stops.map(([name, lat, lng], i) => ({ id: 301 + i, trip_id: 3, name, lat, lng }))
  return {
    members: [1], data: { id: 3, user_id: 1, title: 'Sicily', start_date: day(3), end_date: day(7), currency: 'EUR', owner_username: 'camille' }, places, files: [],
    days: stops.map(([, , , d], i) => ({ id: 3100 + i, trip_id: 3, day_number: i + 1, date: day(d), notes_items: [], assignments: [{ id: 3000 + i, day_id: 3100 + i, order_index: 0, place: places[i] }] })),
  }
}
function base(copies) {
  const places = PLACES.map(([name, lat, lng], i) => ({ id: i + 1, trip_id: 1, name, lat, lng }))
  const photo = (id, name, place_id) => ({ id, trip_id: 1, name: `${name}.jpg`, original_name: `${name}.jpg`, mimetype: 'image/jpeg', mime_type: 'image/jpeg', place_id, content_base64: fs.readFileSync(path.join(SAMPLES, `${name}.jpg`)).toString('base64') })
  const user = (id, username, display_name) => ({ id, username, display_name, avatar: null })
  const all = {
    actingUserId: 1,
    users: { 1: user(1, 'camille', 'Camille Moreau'), 2: user(2, 'noah', 'Noah Lefèvre') },
    operatorEgressHosts: ['localhost'],
    userSettings: { dawarich_url: `http://localhost:${FAKE_DAWARICH}`, dawarich_key: 'made-up-key', immich_url: `http://localhost:${FAKE_IMMICH}`, immich_key: 'made-up-immich-key' },
    trips: {
      1: {
        members: [1, 2],
        data: { id: 1, user_id: 1, title: 'Portugal & Andalucía', start_date: date(1), end_date: date(14), currency: 'EUR', owner_username: 'camille' },
        places,
        days: Array.from({ length: 14 }, (_, d) => ({ id: 100 + d, trip_id: 1, day_number: d + 1, date: date(d + 1), notes_items: [], assignments: PLACES.flatMap(([, , , day], i) => (day === d + 1 ? [{ id: 1000 + i, day_id: 100 + d, order_index: 0, place: places[i] }] : [])) })),
        files: [photo(1, 'cordoba-mihrab', 7), photo(2, 'ronda-bridge', 9), { id: 3, trip_id: 1, name: 'ticket.pdf', original_name: 'ticket.pdf', mimetype: 'application/pdf', content_base64: 'JVBERg==' }],
      },
      2: { members: [1], data: { id: 2, user_id: 1, title: 'Summer ideas', start_date: null, end_date: null, currency: 'EUR', owner_username: 'camille' }, places: [], days: [], files: [] },
    },
  }
  for (let i = 0; i < copies; i++) {
    const id = 11 + i, copy = structuredClone({ ...all.trips[1], files: i === 8 || i === 20 ? all.trips[1].files : [] })
    all.trips[id] = JSON.parse(JSON.stringify(copy).replaceAll('"trip_id":1,', `"trip_id":${id},`))
    all.trips[id].data.id = id
  }
  return all
}
if (process.argv[1] === import.meta.filename) {
  fs.writeFileSync(path.join(ROOT, 'dev-fixtures.json'), JSON.stringify(fixtures()))
  console.log('dev-fixtures.json written')
}
