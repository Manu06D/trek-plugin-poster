// Posters made by 0.9.3, 0.10.0 and 0.11.0, each with what that version drew: they must look the same for ever.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import steps from '../server/lib/steps.js'
import { fixtures, madeUpTracks } from '../scripts/samples.mjs'
import { openPoster } from '../src/doc.js'
import * as draw from '../src/draw.js'
import { tripOf } from '../src/free.js'
import * as print from '../src/print.js'
import { drawing } from './drawing.mjs'

const made = JSON.parse(fs.readFileSync(new URL('posters/lines-0.11.0.json', import.meta.url))), all = fixtures()
const runs = madeUpTracks().map((s) => ({ m: 'g', p: s.map((p) => [p.lat, p.lng]) }))
const tripFor = ({ trip, doc }) => (trip === 'free' ? tripOf(doc) : { trip: { title: 'x' }, ...steps.tripSteps(all.trips[trip].days, all.trips[trip].places, all.trips[trip].reservations) })
for (const x of made) test(`${x.version}, ${x.name}: drawn as it was`, () => {
  const trip = tripFor(x)
  assert.equal(drawing(draw, print, openPoster(structuredClone(x.doc), trip), trip, x.recorded ? runs : null).sum, x.sum)
})
