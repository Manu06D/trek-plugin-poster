// Bundles src/ into client/app.js and the fonts into client/fonts.css. Everything it writes is committed, because
// TREK never builds a plugin.
import fs from 'node:fs'
import path from 'node:path'
import { build } from 'esbuild'

const ROOT = path.join(import.meta.dirname, '..')
const at = (...p) => path.join(ROOT, ...p)
const FONTS = [['inter', 'TP Inter', 700, 300], ['outfit', 'TP Outfit', 600], ['playfair-display', 'TP Playfair', 700], ['lora', 'TP Lora', 600], ['oswald', 'TP Oswald', 600], ['caveat', 'TP Caveat', 700]]

// The version shown in the plugin is the manifest's, never a copy.
const { version } = JSON.parse(fs.readFileSync(at('trek-plugin.json'), 'utf8'))
await build({ define: { __VERSION__: JSON.stringify(version) }, entryPoints: [at('src/main.js')], bundle: true, minify: true, format: 'iife', target: 'es2022', charset: 'utf8', legalComments: 'none', outfile: at('client/app.js') })

fs.rmSync(at('client/fonts'), { recursive: true, force: true })
let css = '', licences = ''
for (const [name, family, bold, regular = 400] of FONTS) {
  const dir = at('node_modules/@fontsource', name)
  for (const weight of [regular, bold]) {
    const source = fs.readFileSync(path.join(dir, `${weight}.css`), 'utf8')
    for (const subset of ['latin-ext', 'latin']) {
      const file = `${name}-${subset}-${weight}-normal.woff2`
      const face = source.split('@font-face').find((b) => b.includes(file))
      const range = /unicode-range:\s*([^;]+);/.exec(face)[1]
      // Inside the style sheet: TREK's frame has no origin of its own, so it may not load font files.
      const data = fs.readFileSync(path.join(dir, 'files', file)).toString('base64')
      css += `@font-face{font-family:"${family}";font-weight:${weight === regular ? 400 : weight};font-display:block;src:url(data:font/woff2;base64,${data}) format("woff2");unicode-range:${range}}\n`
    }
  }
}
fs.writeFileSync(at('client/fonts.css'), css)
for (const name of [...FONTS.map(([n]) => `@fontsource/${n}`), 'pbf', '@mapbox/vector-tile', '@mapbox/point-geometry']) {
  const dir = at('node_modules', name), pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
  const file = fs.readdirSync(dir).find((f) => /^licen[sc]e/i.test(f))
  licences += `==== ${name} ${pkg.version} (${pkg.license})\n\n${fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r/g, '').trim()}\n\n`
}
licences += `==== Poster themes: palettes of maptoposter, https://github.com/originalankur/maptoposter (MIT)\n\n${fs.readFileSync(at('src/themes/LICENSE'), 'utf8').replace(/\r/g, '').trim()}\n`
licences += `\n==== Transport icons: Lucide, https://lucide.dev (ISC)\n\n${fs.readFileSync(at('src/icons/LICENSE'), 'utf8').replace(/\r/g, '').trim()}\n`
fs.writeFileSync(at('client/LICENSES.txt'), licences)
console.log('client/app.js', Math.round(fs.statSync(at('client/app.js')).size / 1024), 'kB')
