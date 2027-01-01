// A canvas that only notes what it is asked to draw, so that two versions of the plugin can be compared without a browser.
import { createHash } from 'node:crypto'

globalThis.Path2D ??= class { constructor(d) { this.d = d } }
const plain = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v?.d ?? (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(plain) : 'object') : v))
const INK = /^(fill|stroke|fillText|strokeText|fillRect|strokeRect)$/
/** Notes the shapes, and with each ink the colours, widths and font it is put down with, in whatever order they were set. */
export function recorder() {
  const calls = []
  let state = { font: '10px x', dash: [] }
  const kept = [], ctx = new Proxy({}, {
    get(_, k) {
      if (k === 'measureText') return (text) => ({ width: String(text).length * Number(/([\d.]+)px/.exec(state.font)[1]) * .5 })
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} })
      if (k === 'save') return () => { kept.push({ ...state }) }
      if (k === 'restore') return () => { state = kept.pop() }
      if (k === 'setLineDash') return (d) => { state.dash = d.map(plain) }
      return k in state ? state[k] : (...args) => { calls.push([k, ...args.map(plain), ...(INK.test(k) ? [Object.fromEntries(Object.entries(state).sort(([a], [b]) => (a < b ? -1 : 1)))] : [])]) }
    },
    set(_, k, v) { state[k] = plain(v); return true },
  })
  return { ctx, calls }
}
/** What a poster draws over its map. */
export function drawing({ drawUnder }, { pageOf }, doc, trip, recorded) {
  const { ctx, calls } = recorder()
  drawUnder(ctx, { doc, page: pageOf(doc.format, doc.orient), view: doc.view, source: { ready: () => null }, trip, recorded, lang: 'en', photoBoxes: [] })
  return { calls, sum: createHash('sha256').update(JSON.stringify(calls)).digest('hex').slice(0, 24) }
}
