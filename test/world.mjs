// The server routes on the SDK's mock TREK, with a real SQLite database behind ctx.db.
import { DatabaseSync } from 'node:sqlite'
import Module, { createRequire } from 'node:module'
import { createMockHost } from 'trek-plugin-sdk/testing'

const require = createRequire(import.meta.url)
// TREK injects the SDK into the plugin; the test does the same.
const load = Module._load
Module._load = (name, ...rest) => (name === 'trek-plugin-sdk' ? { definePlugin: (d) => d } : load(name, ...rest))
export const plugin = require('../server/index.js')
const manifest = require('../trek-plugin.json')

function sqlite() {
  const sq = new DatabaseSync(':memory:')
  const run = (sql, a) => { const s = sq.prepare(sql); return /^\s*SELECT/i.test(sql) ? { rows: s.all(...a) } : { changes: Number(s.run(...a).changes) } }
  return { query: async (sql, ...a) => run(sql, a).rows, exec: async (sql, ...a) => run(sql, a), migrate: async (_, sql) => { sq.exec(sql) }, engine: async () => 'sqlite', tx: async (ops) => ({ results: ops.map((o) => run(o.sql, o.args ?? [])) }) }
}
export const TRIPS = {
  1: { members: [1, 2], data: { id: 1, title: 'Shared', start_date: '2026-05-01', end_date: '2026-05-04' }, places: [{ id: 5, name: 'Porto', lat: 41, lng: -8 }], days: [{ id: 7, day_number: 1, date: '2026-05-01', assignments: [{ id: 9, order_index: 0, place: { id: 5 } }] }],
    files: [{ id: 3, original_name: 'a.jpg', name: 'a.jpg', mime_type: 'image/jpeg', mimetype: 'image/jpeg', content_base64: 'AAAA' }, { id: 4, original_name: 'clip.mp4', name: 'clip.mp4', mime_type: 'video/mp4', mimetype: 'video/mp4', content_base64: 'AAAA' }] },
  2: { members: [1], data: { id: 2, title: 'Empty' }, places: [], days: [], files: [] },
}
export async function world() {
  const db = sqlite(), logs = []
  const as = (user, userSettings = {}) => {
    const host = createMockHost({ grants: manifest.permissions, actingUserId: user, trips: TRIPS, userSettings })
    const ctx = { ...host.ctx, db, log: { info() {}, warn() {}, error: (m) => logs.push(m) } }
    return async (method, path, input = {}) => {
      const r = plugin.routes.find((x) => x.method === method && x.path === path)
      const res = await r.handler({ method, path, query: method === 'GET' ? Object.fromEntries(Object.entries(input).map(([k, v]) => [k, String(v)])) : {}, body: method === 'POST' ? input : {}, user: { id: user, username: 'u' }, headers: {} }, ctx)
      return res.headers['content-type'].startsWith('application/json') ? JSON.parse(res.body) : res
    }
  }
  await plugin.onLoad({ db })
  return { as, db, logs }
}
