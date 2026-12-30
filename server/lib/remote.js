// One request to a server the user owns (Dawarich, Immich), with the failures worth telling apart.
class RemoteError extends Error {
  constructor(code) { super(code); this.code = code }
}

/** `strip` removes what people paste after the address, such as /api. */
function baseAddress(value, strip) {
  let url
  try { url = new URL(String(value).trim()) } catch { throw new RemoteError('badAddress') }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new RemoteError('badAddress')
  return url.origin + url.pathname.replace(/\/+$/, '').replace(strip, '').replace(/\/+$/, '')
}

async function ask(url, { fetch = globalThis.fetch, signal, ...init }) {
  try {
    // A redirect could carry the key to another host, so none is followed.
    return await fetch(url, { ...init, redirect: 'manual', signal })
  } catch (e) {
    const text = `${e?.message} ${e?.cause?.message ?? ''}`
    if (/not in the plugin's declared hosts/.test(text)) throw new RemoteError('hostNotAllowed')
    if (/egress|private|internal/i.test(text)) throw new RemoteError('privateBlocked')
    throw new RemoteError(signal?.aborted ? 'timeout' : 'unreachable')
  }
}

async function readBytes(res, max, signal) {
  const drop = () => { res.body?.cancel?.().catch(() => {}) }
  if (Number(res.headers.get('content-length')) > max) { drop(); throw new RemoteError('tooBig') }
  let size = 0
  const chunks = []
  try {
    for await (const chunk of res.body ?? []) {
      size += chunk.length
      if (size > max) throw new RemoteError('tooBig')
      chunks.push(chunk)
    }
  } catch (e) {
    if (e instanceof RemoteError) throw e
    throw new RemoteError(signal?.aborted ? 'timeout' : 'unreachable')
  }
  return Buffer.concat(chunks)
}

module.exports = { RemoteError, ask, baseAddress, readBytes }
