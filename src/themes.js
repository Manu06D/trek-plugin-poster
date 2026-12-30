// The poster themes: 17 palettes of the maptoposter project (MIT, see themes/LICENSE), kept exactly as they are.
// Everything else a style needs is worked out from the palette here, the same way for all of them.
import PALETTES from './themes/palettes.json' with { type: 'json' }

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
/** `t` of the way from `a` to `b`. */
export const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}` }
const linear = (hex) => rgb(hex).map((v) => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4 })
const light = (hex) => { const [r, g, b] = linear(hex); return .2126 * r + .7152 * g + .0722 * b }
/** Contrast between two colours as WCAG counts it, from 1 to 21. */
export const contrastOf = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
/** How different two colours look (OKLab distance): .02 is barely seen, .15 is plain. */
export function apart(a, b) {
  const lab = (hex) => {
    const [r, g, b] = linear(hex)
    const l = Math.cbrt(.4122 * r + .5363 * g + .0515 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b)
    return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s]
  }
  const x = lab(a), y = lab(b)
  return Math.hypot(...x.map((v, i) => v - y[i]))
}
/** The text colour made quieter, or stronger if it has to be, until it stands at `wanted` from the paper. */
function tone(text, bg, wanted, quieter) {
  const strong = light(bg) > .18 ? '#000000' : '#ffffff'
  let color = text
  if (contrastOf(text, bg) < wanted) for (let t = .04; t <= 1 && contrastOf(color, bg) < wanted; t += .04) color = mix(text, strong, t)
  else if (quieter) for (let t = .04; t < .6; t += .04) { const next = mix(text, bg, t); if (contrastOf(next, bg) < wanted) break; color = next }
  return color
}
const ROUTES = ['#ff3b30', '#ff7a00', '#1477ff', '#ffd60a', '#e6007e', '#00b86b', '#8a3ffc', '#00c2e0']
/** The first of these that stands out from the ground and from every road; else the best of them. */
function routeColor(p) {
  const ground = [p.bg, p.water, p.parks], roads = Object.entries(p).filter(([k]) => k.startsWith('road_')).map(([, v]) => v)
  const score = (c) => Math.min(...roads.map((r) => apart(c, r)), ...ground.map((g) => apart(c, g) * .7), contrastOf(c, p.bg) / 18)
  return ROUTES.find((c) => score(c) > .125) ?? ROUTES.reduce((a, c) => (score(c) > score(a) ? c : a))
}

function themeStyle(p) {
  const dark = light(p.bg) < .18, small = tone(p.text, p.bg, 4.6), quiet = tone(p.text, p.bg, 5, true)
  return {
    poster: true, name: p.name,
    land: p.bg, water: p.water, river: p.water, wood: p.parks, park: p.parks, green: p.parks,
    ice: null, sand: null, urban: null, building: null, border: null, region: null, rail: null, roadEdge: null,
    road: p.road_primary, classes: { road1: p.road_motorway, road2: p.road_primary, road3: p.road_primary, road4: p.road_secondary, road5: p.road_tertiary, road6: p.road_residential, road7: p.road_default },
    text: small, halo: p.bg, sea: quiet, ink: p.text, small, quiet, band: p.gradient_color,
    route: routeColor(p), marker: small, frame: dark ? p.text : p.bg,
  }
}
export const THEMES = Object.fromEntries(Object.entries(PALETTES).map(([k, p]) => [`theme_${k}`, themeStyle(p)]))
export { PALETTES }
