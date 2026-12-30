// Calls to the plugin's own server routes, through TREK's bridge.
import { lane } from './work.js'

const PART = 95000 // TREK refuses a request above 100 kB, JSON around it included
export class ApiError extends Error { constructor(code) { super(code); this.code = code } }

/** `signal` gives up between two attempts; `tries` is how often a lost connection is tried again. */
export async function call(path, body, { signal, tries = 1 } = {}) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted()
    let out
    try { out = await trek.invoke(path, body ? { method: 'POST', body } : undefined) } catch (e) {
      if (e.code === 401) throw new ApiError('signedOut')
      out = { ok: false, error: 'offline' }
    }
    if (typeof out === 'string') { try { out = JSON.parse(out) } catch { out = null } }
    if (out?.ok) return out
    const code = out?.error ?? 'failed'
    // TREK allows a plugin about 20 storage calls a second; wait for the next ones.
    if ((code === 'busy' && attempt < 8) || (code === 'offline' && attempt < tries)) { await new Promise((r) => setTimeout(r, 500 + attempt * 400)); continue }
    throw new ApiError(code)
  }
}

/** Cuts text so that each part stays under the limit once written as JSON. */
export function cut(text, max = PART) {
  const parts = []
  for (let i = 0; i < text.length;) {
    let n = max
    while (JSON.stringify(text.slice(i, i + n)).length > max + 2) n -= 2000
    parts.push(text.slice(i, i + n))
    i += n
  }
  return parts
}

const parts = lane(6) // a browser sends six at a time to one server
async function send(kind, first, text, progress = () => {}, { signal, begun = () => {} } = {}) {
  const list = cut(text), how = { signal, tries: 3 }
  const { id } = await call(kind, { ...first, parts: list.length, size: text.length }, how)
  begun(id)
  let next = 0, done = 0
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (next < list.length) {
      const seq = next++
      await parts(() => call(`${kind}/part`, { id, seq, data: list[seq] }, how))
      progress(++done / list.length)
    }
  }))
  await call(`${kind}/done`, { id }, how)
  return id
}
export async function sendAsset(trip, kind, name, text, progress, how) {
  const go = () => send('/asset', { trip, kind, name }, text, progress, how)
  try { return await go() } catch (e) {
    if (!['notFound', 'incomplete'].includes(e.code)) throw e
    try { return await go() } catch (again) { throw again.code === 'notFound' ? new ApiError('incomplete') : again } // TREK restarted the plugin meanwhile
  }
}
export const sendExport = (trip, text, progress) => send('/export', { trip }, text, progress)

export async function toBase64(blob) {
  const reader = new FileReader() // the browser's own, which does not hold up the page
  await new Promise((ok, fail) => { reader.onload = ok; reader.onerror = () => fail(new ApiError('unreadable')); reader.readAsDataURL(blob) })
  return reader.result.slice(reader.result.indexOf(',') + 1)
}
export function fromBase64(text, type) {
  const s = atob(text), bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return new Blob([bytes], { type })
}
