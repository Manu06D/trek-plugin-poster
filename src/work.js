// Long work done piece by piece, so that the editor stays usable meanwhile.

/** Runs at most `n` things at once; the others wait their turn. */
export function lane(n) {
  let running = 0
  const waiting = []
  return async (run) => {
    if (running < n) running++
    else await new Promise((r) => waiting.push(r)) // takes over the place of the one that ends
    try { return await run() } finally { if (waiting.length) waiting.shift()(); else running-- }
  }
}

/**
 * Does `work(item, i)` for the whole list, a few at a time. One failure does not stop the others, except a `hopeless`
 * one, which the next would meet too: those not started yet then fail for the same reason.
 */
export async function each(list, { width = 3, work, failed, hopeless = () => false, signal }) {
  let next = 0, end = null
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => {
    while (next < list.length && !signal.aborted) {
      const i = next++
      if (end) { failed(list[i], end, i); continue }
      try { await work(list[i], i) } catch (e) {
        if (signal.aborted) return
        if (hopeless(e)) end = e
        failed(list[i], e, i)
      }
    }
  }))
}
