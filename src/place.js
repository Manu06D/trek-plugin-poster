// First position of photos: as close as possible to their step, never over another photo, a marker
// or the text band.
const hit = (a, b, gap) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
const inside = (p, r) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h

/**
 * items: [{ id, w, h, ax, ay }] boxes with the anchor to stay near. blocked: rectangles to avoid.
 * soft: points better left visible, such as the route. coming: how many more, about as large, will need room. Returns [{ id, x, y, scale, crowded }],
 * x and y being centres. A photo that fits nowhere is made smaller; `crowded` says it still overlaps.
 */
export function autoPlace(items, { area, blocked = [], soft = [], gap = 10, coming = 0 }) {
  const free = Math.max(1, area.w * area.h - blocked.reduce((n, r) => n + r.w * r.h, 0))
  const wanted = items.reduce((n, i) => n + (i.w + gap) * (i.h + gap), 0) * (1 + coming / Math.max(1, items.length))
  const start = Math.min(1, Math.sqrt(free * .55 / Math.max(1, wanted)))
  const taken = [...blocked]
  const out = []
  // The largest first: small ones still fit in what is left.
  for (const item of [...items].sort((a, b) => b.w * b.h - a.w * a.h)) {
    let best = null
    for (let scale = start; !best && scale > .3 * start; scale *= .85) best = search(item, scale)
    best ??= search(item, .3 * start, true)
    taken.push({ x: best.x - best.w / 2, y: best.y - best.h / 2, w: best.w, h: best.h })
    out.push({ id: item.id, x: best.x, y: best.y, scale: best.scale, crowded: best.crowded })
  }
  return out

  function search(item, scale, force) {
    const w = item.w * scale, h = item.h * scale
    let best = null
    const stepX = Math.max(8, (area.w - w) / 48), stepY = Math.max(8, (area.h - h) / 64)
    for (let y = area.y; y <= area.y + area.h - h + .01; y += stepY) {
      for (let x = area.x; x <= area.x + area.w - w + .01; x += stepX) {
        const r = { x, y, w, h }
        const dx = Math.max(x - item.ax, 0, item.ax - x - w), dy = Math.max(y - item.ay, 0, item.ay - y - h)
        // Distance from the edge first, then from the centre, so photos gather around their step.
        let cost = Math.hypot(dx, dy) + .25 * Math.hypot(x + w / 2 - item.ax, y + h / 2 - item.ay)
        if (best && cost >= best.cost) continue
        const hits = taken.filter((t) => hit(r, t, gap)).length
        if (hits && !force) continue
        cost += hits * 1000
        for (const p of soft) if (inside(p, r)) cost += 5
        if (!best || cost < best.cost) best = { x: x + w / 2, y: y + h / 2, w, h, scale, cost, crowded: hits > 0 }
      }
    }
    return best ?? (force ? { x: area.x + area.w / 2, y: area.y + area.h / 2, w, h, scale, cost: 0, crowded: true } : null)
  }
}
