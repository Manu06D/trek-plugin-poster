// A photo or a recorded line on its way in. TREK refuses a request above 100 kB, so it comes in parts, and lets a plugin
// make about 20 storage calls a second, so the parts wait here and are written together once all have come.
// What is interrupted or cancelled never reaches the database.
const { StoreError, LIMITS } = require('./store.js')

const MB = 1024 * 1024
const KEEP_MS = 3 * 60 * 1000 // since the last part
const MAX_USER = 20 * MB
const MAX_ALL = 40 * MB // TREK stops a plugin above 300 MB

function uploadsBox(clock = Date.now) {
  const box = new Map() // id -> { user, trip, kind, meta, parts, size, at }
  const sweep = () => { for (const [id, e] of box) if (clock() - e.at > KEEP_MS) box.delete(id) }
  const weigh = (user) => [...box.values()].reduce((n, e) => n + (user == null || e.user === user ? e.size : 0), 0)
  const mine = (user, id) => {
    sweep()
    const e = box.get(id)
    if (!e || e.user !== user) throw new StoreError(404, 'notFound')
    e.at = clock()
    return e
  }
  return {
    begin(user, trip, id, { kind, meta, parts, size }) {
      sweep()
      if (!['photo', 'track'].includes(kind) || !Number.isInteger(parts) || parts < 1 || !Number.isInteger(size) || size < 1) throw new StoreError(400, 'badRequest')
      if (size > LIMITS.asset || parts > Math.ceil(LIMITS.asset / LIMITS.part) + 1) throw new StoreError(413, 'photoTooBig')
      if (weigh(user) + size > MAX_USER || weigh() + size > MAX_ALL) throw new StoreError(503, 'busy') // the page asks again
      box.set(id, { user, trip, kind, meta, parts: new Array(parts).fill(null), size, at: clock() })
    },
    part(user, id, seq, data) {
      const e = mine(user, id)
      if (typeof data !== 'string' || !data || data.length > LIMITS.part || !Number.isInteger(seq) || seq < 0) throw new StoreError(400, 'badRequest')
      if (seq >= e.parts.length) throw new StoreError(404, 'notFound')
      e.parts[seq] = data
    },
    /** The whole of it, or an error when something is missing. It stays here until `drop`, in case writing it must be tried again. */
    whole(user, id) {
      const e = mine(user, id)
      if (e.parts.includes(null) || e.parts.reduce((n, p) => n + p.length, 0) !== e.size) { box.delete(id); throw new StoreError(400, 'incomplete') }
      return e
    },
    has: (user, id) => box.get(id)?.user === user,
    drop(user, id) { if (box.get(id)?.user === user) box.delete(id) },
    /** What this user, and everybody, is sending now. */
    pending: (user) => ({ mine: weigh(user), total: weigh() }),
    clear: () => box.clear(),
  }
}

module.exports = { uploadsBox }
