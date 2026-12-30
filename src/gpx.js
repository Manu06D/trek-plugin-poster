// Points of a GPX file as runs of {lat, lng, t}. `parse` turns text into an XML document.
export function readGpx(text, { from = null, to = null, parse = (s) => new DOMParser().parseFromString(s, 'application/xml') } = {}) {
  const doc = parse(text)
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement?.localName !== 'gpx') return { error: 'notGpx' }
  // A day of margin: the file is in UTC, the trip's dates are local.
  const min = from ? Date.parse(`${from}T00:00:00Z`) / 1000 - 86400 : -Infinity
  const max = to ? Date.parse(`${to}T23:59:59Z`) / 1000 + 86400 : Infinity
  let total = 0
  const read = (parent, tag) => {
    const run = []
    for (const p of parent.getElementsByTagName(tag)) {
      const time = p.getElementsByTagName('time')[0]?.textContent
      const t = time ? Date.parse(time.trim()) / 1000 : NaN
      total++
      if (Number.isFinite(t) && (t < min || t > max)) continue
      const lat = Number(p.getAttribute('lat')), lng = Number(p.getAttribute('lon'))
      if (Number.isFinite(lat) && Number.isFinite(lng)) run.push({ lat, lng, t: Number.isFinite(t) ? t : null })
    }
    return run
  }
  const runs = [...doc.getElementsByTagName('trkseg')].map((s) => read(s, 'trkpt'))
  if (!runs.some((r) => r.length)) runs.push(...[...doc.getElementsByTagName('rte')].map((s) => read(s, 'rtept')))
  const kept = runs.filter((r) => r.length > 1)
  return kept.length ? { runs: kept.map((points) => ({ points })) } : { error: total ? 'gpxOtherDates' : 'gpxEmpty' }
}
