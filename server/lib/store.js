// The plugin's own database: one poster per user and trip, plus the photos and recorded line that
// user added to it. Every statement is bound to the user id of the request.
//
// A poster without a trip is kept in the same tables under a negative number drawn at random, which no trip can have. It
// needs no change to the tables, and it has no one but its author: whether they may open it is whether it is theirs.
const { randomInt } = require('node:crypto')
const MB = 1024 * 1024
const LIMITS = {
  doc: 95000, // TREK refuses a request body above 100 kB
  part: 96000,
  asset: 8 * MB,
  user: 80 * MB,
  total: 220 * MB, // TREK caps the whole database at 256 MB
  free: 60, // posters without a trip, for one person
}

class StoreError extends Error {
  constructor(status, code) { super(code); this.status = status; this.code = code }
}

/** Postgres wants $1, $2 where SQLite wants ?. No statement here holds a literal question mark. */
const numbered = (sql) => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`) }

/** What a poster without a trip says of itself, checked: its name, its dates and how many steps it has. */
const aboutFree = (doc) => ({ name: String(doc?.free?.name ?? '').slice(0, 200), start: doc?.free?.start ?? null, end: doc?.free?.end ?? null, steps: doc?.free?.steps?.length ?? 0 })

const MIGRATIONS = [
  ['001_posters', 'CREATE TABLE IF NOT EXISTS posters (user_id INTEGER NOT NULL, trip_id INTEGER NOT NULL, doc TEXT NOT NULL, rev INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, trip_id))'],
  ['002_assets', 'CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, trip_id INTEGER NOT NULL, kind TEXT NOT NULL, meta TEXT NOT NULL, parts INTEGER NOT NULL, size INTEGER NOT NULL, ready INTEGER NOT NULL, created_at TEXT NOT NULL)'],
  ['003_parts', 'CREATE TABLE IF NOT EXISTS parts (asset_id TEXT NOT NULL, seq INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (asset_id, seq))'],
  ['004_prefs', 'CREATE TABLE IF NOT EXISTS prefs (user_id INTEGER PRIMARY KEY, frame TEXT NOT NULL)'],
]

/** The frame given to new photos, checked: it comes back in the user's next poster. */
function cleanFrame(f) {
  const { shape, size, outline } = f ?? {}
  if (!['rect', 'square', 'rounded', 'circle', 'polaroid'].includes(shape) || !['S', 'M', 'L'].includes(size)) return null
  if (!/^#[0-9a-f]{6}$/i.test(outline?.color) || !(outline.width >= 0 && outline.width <= 16)) return null
  return { shape, size, outline: { color: outline.color, width: Number(outline.width) } }
}

async function migrate(db) {
  for (const [id, sql] of MIGRATIONS) await db.migrate(id, sql)
}

function store(ctx) {
  let engine
  const text = async (sql) => {
    engine ??= (await ctx.db.engine().catch(() => 'sqlite'))
    return engine === 'postgres' ? numbered(sql) : sql
  }
  const query = async (sql, ...args) => ctx.db.query(await text(sql), ...args)
  const exec = async (sql, ...args) => ctx.db.exec(await text(sql), ...args)
  const tx = async (ops) => {
    const list = []
    for (const [sql, ...args] of ops) list.push({ sql: await text(sql), args })
    return ctx.db.tx(list)
  }
  const dropAssets = (where, ...args) => tx([
    [`DELETE FROM parts WHERE asset_id IN (SELECT id FROM assets WHERE ${where})`, ...args],
    [`DELETE FROM assets WHERE ${where}`, ...args],
  ])

  return {
    async list(user) {
      return (await query('SELECT trip_id, updated_at FROM posters WHERE user_id = ? AND trip_id > 0', user)).map((r) => ({ trip: Number(r.trip_id), updated: r.updated_at }))
    },

    /** The posters without a trip, the last changed first. */
    async listFree(user) {
      const rows = await query('SELECT trip_id, doc, updated_at FROM posters WHERE user_id = ? AND trip_id < 0 ORDER BY updated_at DESC', user)
      return rows.map((r) => ({ id: Number(r.trip_id), ...aboutFree(JSON.parse(r.doc)), updated: r.updated_at }))
    },
    async addFree(user, doc, now) {
      const [{ n }] = await query('SELECT COUNT(*) AS n FROM posters WHERE user_id = ? AND trip_id < 0', user)
      if (Number(n) >= LIMITS.free) throw new StoreError(413, 'tooManyFree')
      // Never a number used before: a window left open on a deleted poster must not write over another one.
      const id = -randomInt(1, 2 ** 31 - 1)
      await this.save(user, id, doc, 0, now)
      return id
    },
    /** Another name; the title follows if it still was the name. */
    async renameFree(user, id, name, now) {
      const { doc, rev } = await this.load(user, id) ?? {}
      if (!doc) throw new StoreError(403, 'forbidden')
      const title = doc.texts?.title
      if (title && title.text === doc.free.name) title.text = name
      doc.free.name = name
      return this.save(user, id, doc, rev, now)
    },

    async load(user, trip) {
      const [row] = await query('SELECT doc, rev FROM posters WHERE user_id = ? AND trip_id = ?', user, trip)
      return row ? { doc: JSON.parse(row.doc), rev: Number(row.rev) } : null
    },

    /** Refuses to overwrite a newer copy saved from another tab. Returns the new revision. */
    async save(user, trip, doc, rev, now) {
      const json = JSON.stringify(doc)
      if (Buffer.byteLength(json) > LIMITS.doc) throw new StoreError(413, 'posterTooBig')
      const done = rev === 0
        ? await exec('INSERT INTO posters (user_id, trip_id, doc, rev, updated_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT (user_id, trip_id) DO NOTHING', user, trip, json, now)
        : await exec('UPDATE posters SET doc = ?, rev = rev + 1, updated_at = ? WHERE user_id = ? AND trip_id = ? AND rev = ?', json, now, user, trip, rev)
      if (!done.changes) throw new StoreError(409, 'savedElsewhere')
      return rev + 1
    },

    /** The default frame this user chose last, on any poster. */
    async frame(user) {
      const [row] = await query('SELECT frame FROM prefs WHERE user_id = ?', user)
      return row ? cleanFrame(JSON.parse(row.frame)) : null
    },
    async saveFrame(user, value) {
      const frame = cleanFrame(value)
      if (frame) await exec('INSERT INTO prefs (user_id, frame) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET frame = excluded.frame', user, JSON.stringify(frame))
    },

    async reset(user, trip) {
      await dropAssets('user_id = ? AND trip_id = ?', user, trip)
      await exec('DELETE FROM posters WHERE user_id = ? AND trip_id = ?', user, trip)
    },

    /** Forgets additions the saved poster no longer uses. Recent ones stay: an undo may bring them back. */
    async tidy(user, trip, used, before) {
      const rows = await query('SELECT id FROM assets WHERE user_id = ? AND trip_id = ? AND created_at < ?', user, trip, before)
      for (const { id } of rows) if (!used.has(id)) await dropAssets('user_id = ? AND id = ?', user, id)
    },

    /** Refuses `size` more when the space is used up. `pending` is what is being sent and not written yet. */
    async room(user, size, pending = { mine: 0, total: 0 }) {
      const [sum] = await query('SELECT COALESCE(SUM(size), 0) AS total, COALESCE(SUM(CASE WHEN user_id = ? THEN size ELSE 0 END), 0) AS mine FROM assets', user)
      if (Number(sum.mine) + pending.mine + size > LIMITS.user) throw new StoreError(413, 'userFull')
      if (Number(sum.total) + pending.total + size > LIMITS.total) throw new StoreError(413, 'storeFull')
    },

    /** All or nothing, in one call: TREK allows 20 a second. Written twice, it changes nothing. */
    async add(user, trip, { id, kind, meta, parts, size }, now) {
      await tx([
        ['INSERT INTO assets (id, user_id, trip_id, kind, meta, parts, size, ready, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?) ON CONFLICT (id) DO NOTHING', id, user, trip, kind, JSON.stringify(meta ?? {}).slice(0, 2000), parts.length, size, now],
        ...parts.map((data, seq) => ['INSERT INTO parts (asset_id, seq, data) VALUES (?, ?, ?) ON CONFLICT (asset_id, seq) DO NOTHING', id, seq, data]),
      ])
    },

    async drop(user, ids) {
      if (ids.length) await dropAssets(`user_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, user, ...ids)
    },

    async asset(user, id) {
      const [row] = await query('SELECT trip_id, kind FROM assets WHERE id = ? AND user_id = ? AND ready = 1', id, user)
      if (!row) throw new StoreError(404, 'notFound')
      return { trip: Number(row.trip_id), kind: row.kind }
    },

    async assetData(user, id) {
      const rows = await query('SELECT p.data FROM parts p JOIN assets a ON a.id = p.asset_id WHERE a.id = ? AND a.user_id = ? ORDER BY p.seq', id, user)
      return rows.map((r) => r.data).join('')
    },

    async deleteUser(user) {
      await dropAssets('user_id = ?', user)
      await exec('DELETE FROM posters WHERE user_id = ?', user)
      await exec('DELETE FROM prefs WHERE user_id = ?', user)
    },

    async exportUser(user) {
      const posters = await query('SELECT trip_id, doc, updated_at FROM posters WHERE user_id = ?', user)
      const assets = await query('SELECT id, trip_id, kind, meta, size, created_at FROM assets WHERE user_id = ?', user)
      const tracks = []
      for (const a of assets) if (a.kind === 'track') tracks.push({ id: a.id, trip_id: a.trip_id, line: await this.assetData(user, a.id) })
      return { posters: posters.map((p) => ({ ...p, doc: JSON.parse(p.doc) })), added: assets, recorded_routes: tracks, default_frame: await this.frame(user) }
    },
  }
}

module.exports = { LIMITS, StoreError, migrate, numbered, store }
