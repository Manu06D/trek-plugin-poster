import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import track from '../server/lib/track.js'
import dawarich from '../server/lib/dawarich.js'
const { normaliseTrack } = track
const { apiBase, fetchRecording } = dawarich

const drive = (lat, lng, t, n = 20, every = 60) => Array.from({ length: n }, (_, i) => ({ lat: lat + i * .01, lng: lng + (i % 3) * .001, t: t + i * every }))

test('a pause in the recording splits the line instead of joining both ends', () => {
  const out = normaliseTrack([{ points: [...drive(40, 0, 0), ...drive(41, 1, 20000)] }])
  assert.deepEqual(out.map((s) => s.m), ['g', 'g'])
})
test('a stop in the same spot does not split it', () => {
  const a = drive(40, 0, 0), last = a.at(-1)
  assert.equal(normaliseTrack([{ points: [...a, { ...last, t: last.t + 9000 }, ...drive(last.lat, last.lng, last.t + 9100)] }]).length, 1)
})
test('a noisy flight becomes one clean hop', () => {
  const flight = Array.from({ length: 60 }, (_, i) => ({ lat: 40.3 + i * .12 + (i % 2) * .05, lng: i * .1, t: 5000 + i * 60 }))
  const out = normaliseTrack([{ points: [...drive(40, 0, 0), ...flight, ...drive(47.5, 6, 12000)] }])
  assert.equal(out.filter((s) => s.m === 'f').length, 1)
  assert.equal(out.find((s) => s.m === 'f').p.length, 2)
  assert.deepEqual(out.map((s) => s.m), ['g', 'f', 'g'])
})
test('a flight nobody recorded, between two tracks, is still seen', () => {
  const out = normaliseTrack([{ points: drive(41, 2, 0) }, { points: drive(60, 25, 3600 * 4) }])
  assert.deepEqual(out.map((s) => s.m), ['g', 'f', 'g'])
})
test('a single wild point is dropped, long lines are reduced', () => {
  const a = drive(40, 0, 0, 200); a[50] = { lat: 48, lng: 10, t: a[50].t }
  const out = normaliseTrack([{ points: a }])
  assert.equal(out.length, 1)
  assert.ok(out[0].p.every(([lat]) => lat < 43) && out[0].p.length <= 200)
  const straight = Array.from({ length: 5000 }, (_, i) => ({ lat: 40 + i * .0001, lng: 0, t: i * 10 }))
  assert.equal(normaliseTrack([{ points: straight }])[0].p.length, 2)
})
test('nothing recorded gives nothing', () => assert.deepEqual(normaliseTrack([]), []))

async function fake(handler, run) {
  const seen = [], server = http.createServer((q, r) => { seen.push({ url: new URL(q.url, 'http://x'), auth: q.headers.authorization }); handler(q, r, seen.at(-1).url) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  try { return await run(`http://127.0.0.1:${server.address().port}`, seen) } finally { server.closeAllConnections(); server.close() }
}
const json = (r, body, headers = {}) => { r.writeHead(200, { 'content-type': 'application/json', ...headers }); r.end(JSON.stringify(body)) }
const window = { from: new Date('2026-05-01T00:00:00Z'), to: new Date('2026-05-09T23:59:59Z') }
const feature = (id, mode, line) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: { id, dominant_mode: mode, start_at: `2026-05-0${id}T08:00:00Z`, end_at: `2026-05-0${id}T10:00:00Z` } })

test('Dawarich tracks: all pages, trip dates only, key in a header and not in the address', () => fake(
  (q, r, u) => json(r, { features: [feature(Number(u.searchParams.get('page')), u.searchParams.get('page') === '2' ? 'flying' : 'driving', [[0, 40], [.1, 40.1], [5, 44]])] }, { 'x-total-pages': '3' }),
  async (url, seen) => {
    const out = await fetchRecording({ url: url + '/api/v1/', key: 'k3y', ...window })
    assert.equal(out.runs.length, 3); assert.equal(out.source, 'tracks')
    assert.deepEqual(out.runs[0].points[0], { lat: 40, lng: 0, t: Date.parse('2026-05-01T08:00:00Z') / 1000 })
    assert.ok(seen.every((s) => s.auth === 'Bearer k3y' && !s.url.href.includes('k3y') && s.url.pathname === '/api/v1/tracks'))
    assert.equal(seen[0].url.searchParams.get('start_at'), '2026-05-01T00:00:00Z')
    assert.ok(normaliseTrack(out.runs).some((s) => s.m === 'f'))
  }))
test('Dawarich points are used when it has no tracks', () => fake(
  (q, r, u) => (u.pathname.endsWith('/tracks') ? json(r, { features: [] }) : json(r, [{ latitude: '40.1', longitude: '2.0', timestamp: 60 }, { latitude: '40.0', longitude: '2.0', timestamp: 0 }])),
  async (url) => { const out = await fetchRecording({ url, key: 'k', ...window }); assert.equal(out.source, 'points'); assert.deepEqual(out.runs[0].points.map((p) => p.t), [0, 60]) }))
test('Dawarich failures are told apart, and a redirect never receives the key', async () => {
  const code = (handler) => fake(handler, (url) => fetchRecording({ url, key: 'k', ...window }).then(() => null, (e) => e.code))
  assert.equal(await code((q, r) => { r.writeHead(401); r.end() }), 'badKey')
  assert.equal(await code((q, r) => { r.writeHead(200); r.end('<html>login</html>') }), 'notDawarich')
  assert.equal(await code((q, r) => { r.writeHead(500); r.end() }), 'unreachable')
  let reached = false
  await fake((q, r) => { reached = true; json(r, {}) }, async (other) => assert.equal(await code((q, r) => { r.writeHead(302, { location: other }); r.end() }), 'redirect'))
  assert.equal(reached, false)
  const refused = async () => { throw new TypeError("egress: x is not in the plugin's declared hosts") }
  await assert.rejects(fetchRecording({ url: 'https://x', key: 'k', ...window, fetch: refused }), { code: 'hostNotAllowed' })
})
test('Dawarich addresses as people paste them', () => {
  for (const v of ['https://d.example', 'https://d.example/', 'https://d.example/api', ' https://d.example/api/v1/ ']) assert.equal(apiBase(v), 'https://d.example/api/v1')
  for (const v of ['d.example', 'ftp://d.example', 'https://user:pw@d.example', '']) assert.throws(() => apiBase(v), { code: 'badAddress' })
})
