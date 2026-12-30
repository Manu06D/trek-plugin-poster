// One version number: the manifest's. The committed bundle must have been built from it.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const { version } = JSON.parse(read('trek-plugin.json'))
test('the bundle shows the version of the manifest, and no source holds a copy of it', () => {
  assert.ok(read('client/app.js').includes(`"${version}"`) || read('client/app.js').includes(`v${version}`), 'run npm run build')
  assert.ok(!read('client/app.js').includes('__VERSION__'))
  for (const f of fs.readdirSync(new URL('../src', import.meta.url)).filter((n) => n.endsWith('.js'))) assert.ok(!read(`src/${f}`).includes(version), f)
  assert.equal(JSON.parse(read('package.json')).version, version)
})
