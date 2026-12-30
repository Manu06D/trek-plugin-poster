// A finished PDF on its way to the browser's downloads. The sandboxed page may not download, but it
// may ask TREK to open a link, and TREK serves this route as an attachment. TREK carries a route's
// answer as text, so the PDF is written in ASCII only. Kept in memory for a few minutes, never on disk.
const { StoreError } = require('./store.js')

const KEEP_MS = 10 * 60 * 1000
const MAX_ONE = 60 * 1024 * 1024
const MAX_ALL = 90 * 1024 * 1024
const PART = 96000

function exportsBox(clock = Date.now) {
  const box = new Map() // id -> { user, trip, parts, size, body, at }
  const weigh = () => [...box.values()].reduce((n, e) => n + e.size, 0)
  const sweep = () => { for (const [id, e] of box) if (clock() - e.at > KEEP_MS) box.delete(id) }
  const mine = (user, id) => {
    sweep()
    const e = box.get(id)
    if (!e || e.user !== user) throw new StoreError(404, 'exportGone')
    return e
  }
  return {
    begin(user, trip, id, parts, size) {
      sweep()
      for (const [k, e] of box) if (e.user === user) box.delete(k)
      if (!Number.isInteger(parts) || parts < 1 || !Number.isInteger(size) || size < 1 || parts > Math.ceil(size / 1000) + 1) throw new StoreError(400, 'badRequest')
      if (size > MAX_ONE) throw new StoreError(413, 'exportTooBig')
      if (weigh() + size > MAX_ALL) throw new StoreError(503, 'exportBusy')
      box.set(id, { user, trip, parts: new Array(parts).fill(null), size, body: null, at: clock() })
    },
    part(user, id, seq, data) {
      const e = mine(user, id)
      if (e.body || !Number.isInteger(seq) || seq < 0 || seq >= e.parts.length || typeof data !== 'string' || data.length > PART || /[^\n\r\t\x20-\x7e]/.test(data)) throw new StoreError(400, 'badRequest')
      e.parts[seq] = data
      e.at = clock()
    },
    finish(user, id) {
      const e = mine(user, id)
      const body = e.parts.includes(null) ? '' : e.parts.join('')
      if (body.length !== e.size || !body.startsWith('%PDF-')) { box.delete(id); throw new StoreError(400, 'incomplete') }
      e.body = body
      e.parts = []
    },
    take(user, id) {
      const e = mine(user, id)
      if (!e.body) throw new StoreError(404, 'exportGone')
      return e
    },
    clear: () => box.clear(),
  }
}

module.exports = { exportsBox }
