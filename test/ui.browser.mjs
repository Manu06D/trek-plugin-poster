// Drives the editor in the SDK preview, with the sample trip and fake Dawarich and Immich servers.
//   npm run test:ui      (needs Chrome or Edge, and the network for the map)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { THEMES } from '../src/themes.js'
import { gpx } from '../scripts/samples.mjs'
import { sample, start } from './dev.mjs'

const PORT = 4393
const dev = await start(PORT, 25)
const OUT = path.join(import.meta.dirname, '../.dev')
fs.mkdirSync(OUT, { recursive: true })
const near = (a, b, d = .01) => assert.ok(Math.abs(a - b) <= d, `${a} is not near ${b}`)
const grip = (a, i = 0) => a.frame.locator('.grip[data-id^="photo:"]').nth(i)
async function add(a, names) {
  const before = (await a.peek()).doc.photos.length
  await a.frame.setInputFiles('input[type=file][multiple]', names.map(sample))
  await a.frame.waitForFunction((n) => __poster().doc.photos.length === n && !document.querySelector('.job:not([hidden])'), before + names.length, { timeout: 40000 })
}
const drawn = (a) => a.frame.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
async function drag(a, locator, dx, dy) {
  await drawn(a)
  const b = await locator.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2
  await a.page.mouse.move(x, y); await a.page.mouse.down(); await a.page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 }); await a.page.mouse.move(x + dx, y + dy, { steps: 4 }); await a.page.mouse.up()
}

// The plugin keeps one finished PDF per person, so tests that run together take turns.
let turn = Promise.resolve()
function makePdf(frame, use) {
  const mine = turn.then(async () => {
    await frame.click('#export'); await frame.click('#make')
    const link = await frame.waitForSelector('#download', { timeout: 60000 })
    return use(await fetch(await link.getAttribute('data-link')))
  })
  turn = mine.catch(() => {})
  return mine
}

/** Exports a PNG and compares it with what the editor shows, both at 400 pixels wide: whole page, then around each photo. */
async function exportAgainstEditor(a) {
  await drawn(a)
  await a.frame.evaluate(() => { const p = __poster(), H = Math.round(400 * p.page.H / p.page.W), c = document.createElement('canvas'); c.width = 400; c.height = H; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.fillStyle = document.querySelector('.paper').style.background; x.fillRect(0, 0, 400, H); for (const y of document.querySelectorAll('.paper canvas')) x.drawImage(y, 0, 0, 400, H); globalThis.seen = x.getImageData(0, 0, 400, H).data })
  await a.frame.click('#export'); await a.frame.locator('dialog input[value=png]').check({ force: true }); await a.frame.click('#make')
  await a.frame.waitForSelector('#png', { timeout: 60000 })
  const off = await a.frame.evaluate(async () => {
    const i = document.getElementById('png'); await i.decode()
    const p = __poster(), k = 400 / p.page.W, H = Math.round(p.page.H * k), c = document.createElement('canvas'); c.width = 400; c.height = H
    const x = c.getContext('2d'); x.drawImage(await createImageBitmap(i, { resizeWidth: 400, resizeHeight: H, resizeQuality: 'high' }), 0, 0)
    const d = x.getImageData(0, 0, 400, H).data
    const mean = (x0, y0, x1, y1) => { let sum = 0, n = 0; for (let yy = Math.max(0, y0 | 0); yy < Math.min(H, y1); yy++) for (let xx = Math.max(0, x0 | 0); xx < Math.min(400, x1); xx++) for (let z = 0; z < 3; z++) { const at = (yy * 400 + xx) * 4 + z; sum += Math.abs(d[at] - seen[at]); n++ } return sum / n }
    return { page: mean(0, 0, 400, H), photos: p.doc.photos.map((q) => { const r = q.size * .65; return mean((q.x - r) * k, (q.y - r) * k, (q.x + r) * k, (q.y + r) * k) }) }
  })
  await a.frame.getByRole('button', { name: /Close|Fermer/ }).click()
  return off
}
const themeCase = (part) => async () => {
  const a = await dev.open({ trip: 20 + part, size: { width: 1100, height: 760 } }), f = a.frame, style = (k) => f.click(`[data-style=${k}]`)
  await a.ready()
  await add(a, ['lisbon-tram', 'ronda-town'])
  await f.click('[data-tab=page]'); await f.selectOption('#format', 'a4'); await a.ready()
  await f.click('[data-tab=map]')
  const names = Object.keys(THEMES).filter((_, i) => i % 3 === part), result = []
  for (const k of names) {
    const was = (await a.peek()).doc
    await style(k); await a.ready()
    const { doc } = await a.peek(), t = THEMES[k]
    assert.deepEqual([doc.style, doc.route.color, doc.band.color, doc.texts.title.color, doc.texts.title.font, doc.photos[0].outline.color], [k, t.route, t.band, t.ink, 'oswald', t.frame])
    await a.page.keyboard.press('Control+z')
    assert.deepEqual((await a.peek()).doc, was, `${k}: one step to undo`)
    await a.page.keyboard.press('Control+y'); await a.ready()
    const off = await exportAgainstEditor(a)
    result.push(`${t.name} ${off.page.toFixed(1)}`)
    assert.ok(off.page < 5 && off.photos.every((x) => x < 10), `${k}: ${JSON.stringify(off)}`)
  }
  console.log('     export against editor (0-255):', result.join(', '))
  assert.deepEqual(a.problems, [])
}

const VERSION = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../trek-plugin.json'))).version
/** Slows every part of a photo sent to the server, and notes the ids given to the photos. */
function slowly(ms) {
  let now = 0, most = 0
  const ids = []
  return { ids, most: () => most, on: async (p) => {
    p.on('response', async (r) => { if (/\/asset$/.test(r.url())) await r.json().then((x) => x.id && ids.push(x.id), () => {}) })
    await p.route(/\/asset\/part/, async (r) => { most = Math.max(most, ++now); await new Promise((ok) => setTimeout(ok, ms)); now--; await r.continue().catch(() => {}) })
  } }
}
const jobEnds = (a) => a.frame.waitForFunction(() => !document.querySelector('.job:not([hidden])'), null, { timeout: 40000 })
const watchJob = (a) => a.frame.evaluate(() => { window.jobLog = []; new MutationObserver(() => { const j = document.querySelector('.job:not([hidden])'); if (j?.firstChild) jobLog.push({ text: j.querySelector('.grow span').textContent, value: j.querySelector('progress').value }) }).observe(document.querySelector('.job'), { subtree: true, childList: true, attributes: true, characterData: true }) })
const drop = (a, name) => a.frame.evaluate(({ name, data }) => {
  const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], `${name}.jpg`, { type: 'image/jpeg' }))
  document.querySelector('.desk').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d }))
}, { name, data: fs.readFileSync(sample(name)).toString('base64') })

const legGrip = (a, key) => a.frame.locator(`.grip[data-id="leg:${key}"]`)
// -- posters without a trip
const PLACES = {
  paris: [{ name: 'Paris', where: 'Île-de-France, France', lat: 48.8566, lng: 2.3522, extent: [2.22, 48.9, 2.47, 48.81] }, { name: 'Paris', where: 'Texas, United States', lat: 33.66, lng: -95.55 }],
  lyon: [{ name: 'Lyon', where: 'Auvergne-Rhône-Alpes, France', lat: 45.7578, lng: 4.832 }],
  annecy: [{ name: 'Annecy', where: 'Haute-Savoie, France', lat: 45.8992, lng: 6.1294 }],
  islande: [{ name: 'Islande', where: '', lat: 64.98, lng: -18.1, extent: [-24.6, 66.6, -13.4, 63.3] }],
}
/** The search is answered here: the real one is not for tests. Words without an answer fail as when it is down. */
const places = (asked = []) => (page) => page.route(/\/places\?/, (r) => {
  const q = new URL(r.request().url()).searchParams.get('q'); asked.push(q)
  const list = q === 'rien' ? [] : PLACES[q.toLowerCase()]
  return r.fulfill({ contentType: 'application/json', body: JSON.stringify(list ? { ok: true, places: list } : { ok: false, error: 'search.unreachable' }) })
})
const stepNames = async (a) => { const { doc } = await a.peek(); return doc.free.steps.map((s) => doc.steps[s.key]?.name ?? s.name) }
async function blank({ name, from, to, ...more }) {
  const a = await dev.open({ trip: null, ...more }), f = a.frame
  // TREK's settings reach the page just after its first drawing.
  await f.waitForFunction((l) => document.documentElement.lang === l && document.getElementById('new-free'), more.locale ?? 'en'); await a.page.waitForTimeout(200)
  for (let i = 0; i < 5 && !await f.locator('#ask-name').count(); i++) { await f.click('#new-free'); await f.waitForSelector('#ask-name', { timeout: 1000 }).catch(() => {}) } // the list may have been drawn again meanwhile
  await f.fill('#ask-name', name)
  if (from) { await f.fill('#ask-from', from); await f.fill('#ask-to', to ?? '') }
  await f.click('#ask-ok'); await f.waitForFunction(() => globalThis.__poster?.(), null, { timeout: 15000 }); await a.ready()
  return a
}
async function find(a, q, i = 0) {
  const n = (await a.peek()).doc.free.steps.length
  await a.frame.fill('#place-q', q); await a.page.keyboard.press('Enter'); await a.frame.locator('.found li > button:first-child').nth(i).click()
  assert.equal((await a.peek()).doc.free.steps.length, n + 1)
}
const rowOf = (f, name) => f.locator('.trips-free li').filter({ hasText: name })
const CASES = {
  async 'a blank poster: created, steps searched, renamed, reordered, removed; lines, photo; found again, exported, renamed, deleted'() {
    const asked = [], a = await blank({ name: 'Alpes en train', from: '2026-06-01', to: '2026-06-04', locale: 'fr', before: places(asked) }), f = a.frame
    assert.equal(await f.locator('[data-tab=route]').getAttribute('aria-selected'), 'true', 'starts where steps are added')
    assert.match((await a.peek()).doc.texts.dates.text, /juin 2026/)
    await find(a, 'Paris'); await find(a, 'Lyon'); await find(a, 'Annecy')
    assert.equal(await f.evaluate(() => document.activeElement.id), 'place-q', 'ready for the next one')
    assert.deepEqual(asked, ['Paris', 'Lyon', 'Annecy'], 'only when asked')
    await a.ready()
    await a.page.screenshot({ path: path.join(OUT, 'free-steps-fr.png') })
    const [k0, k1, k2] = (await a.peek()).doc.free.steps.map((s) => s.key)
    await f.locator(`#up-${k2}`).focus(); await a.page.keyboard.press('Enter')
    assert.deepEqual(await stepNames(a), ['Paris', 'Annecy', 'Lyon'])
    assert.equal(await f.evaluate(() => document.activeElement.id), `up-${k2}`)
    await a.page.keyboard.press('Enter'); assert.deepEqual(await stepNames(a), ['Annecy', 'Paris', 'Lyon'])
    assert.equal(await f.evaluate(() => document.activeElement.id), `down-${k2}`, 'the first cannot go higher')
    await f.click(`#down-${k2}`); await f.click(`#down-${k2}`); assert.deepEqual(await stepNames(a), ['Paris', 'Lyon', 'Annecy'])
    await f.click(`#drop-${k1}`); assert.deepEqual(await stepNames(a), ['Paris', 'Annecy'])
    await a.page.keyboard.press('Control+z'); assert.deepEqual(await stepNames(a), ['Paris', 'Lyon', 'Annecy'])
    const name = f.locator('.steps .head input:not([type=checkbox])').first(); await name.fill('Gare de Lyon'); await name.blur()
    assert.deepEqual(await stepNames(a), ['Gare de Lyon', 'Lyon', 'Annecy'])
    // The lines, as for a trip; nothing is known of the transports.
    await f.locator('#leg-show-both').check({ force: true }); assert.equal(await f.locator('#leg-icon-auto').count(), 0)
    await f.locator('#leg-icon-train').check({ force: true }); await f.fill('#leg-text', 'TGV'); await drawn(a)
    assert.deepEqual((await a.peek()).labels.map((l) => [l.icon, l.words]), [['train', 'TGV'], ['train', 'TGV']])
    await f.click('[data-tab=photos]'); assert.equal(await f.getByText('Depuis les fichiers du voyage').count(), 0)
    await add(a, ['lisbon-tram'])
    await f.click('[data-tab=page]'); await f.selectOption('#format', 'a4'); await f.click('[data-tab=map]'); await f.click('[data-style=theme_autumn]'); await a.ready()
    let off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    await a.page.screenshot({ path: path.join(OUT, 'free-editor-fr.png') })
    await a.saved(); const { doc } = await a.peek()
    // Back to the list, then again.
    await f.click('#back'); const row = rowOf(f, 'Alpes en train'); await row.waitFor()
    assert.match(await row.innerText(), /3 étapes/)
    await row.locator('button').first().click(); await f.waitForFunction(() => globalThis.__poster?.(), null, { timeout: 15000 }); await a.ready()
    assert.deepEqual((await a.peek()).doc, doc)
    off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    await makePdf(f, async (r) => assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString(), '%PDF-'))
    await f.locator('dialog .end button').first().click()
    await f.click('#back'); await row.waitFor(); await row.locator('[data-act=rename]').click(); await f.fill('#ask-name', 'Alpes 2026'); await a.page.keyboard.press('Enter')
    const renamed = rowOf(f, 'Alpes 2026'); await renamed.waitFor(); assert.equal(await rowOf(f, 'Alpes en train').count(), 0)
    await a.page.screenshot({ path: path.join(OUT, 'free-list-fr.png') })
    a.page.once('dialog', (d) => d.dismiss()); await renamed.locator('[data-act=remove]').click(); await a.page.waitForTimeout(300); assert.equal(await renamed.count(), 1, 'asked first')
    a.page.once('dialog', (d) => d.accept()); await renamed.locator('[data-act=remove]').click(); await renamed.waitFor({ state: 'detached' })
    assert.deepEqual(a.problems, [])
  },
  async 'a blank poster: steps chosen on the map with the mouse and with the keyboard, typed positions, a search that fails'() {
    const a = await blank({ name: 'By hand', before: places() }), f = a.frame, pan = f.locator('.pan')
    assert.deepEqual([(await a.peek()).doc.free.start, (await a.peek()).doc.texts.dates.text], [null, ''])
    await f.fill('#place-q', 'nowhere'); await f.click('#place-go'); await f.waitForSelector('#free-add .error')
    await f.fill('#place-q', 'rien'); await f.click('#place-go'); await f.getByText('Nothing found').waitFor()
    await f.fill('#place-q', 'Paris'); await f.click('#place-go'); await f.locator('.found .icon').first().click(); await a.ready()
    assert.equal((await a.peek()).doc.free.steps.length, 0, 'only the map moved')
    const view = (await a.peek()).doc.view, box = await pan.boundingBox(), at = (x, y) => [box.x + box.width * x, box.y + box.height * y]
    await f.click('#pick'); await a.page.mouse.click(...at(.35, .3)); await a.page.mouse.click(...at(.65, .55))
    let { doc } = await a.peek()
    assert.equal(doc.free.steps.length, 2); assert.deepEqual(doc.view, view, 'the map stays under the pointer')
    for (const s of doc.free.steps) { near(s.lat, 48.86, .5); near(s.lng, 2.35, .5); assert.ok(s.name) }
    assert.ok(doc.free.steps[0].lng < doc.free.steps[1].lng && doc.free.steps[0].lat > doc.free.steps[1].lat)
    await a.page.mouse.move(...at(.5, .4)); await a.page.mouse.down(); await a.page.mouse.move(...at(.6, .5), { steps: 5 }); await a.page.mouse.up()
    doc = (await a.peek()).doc; assert.equal(doc.free.steps.length, 2, 'a drag still moves the map'); assert.notDeepEqual(doc.view, view)
    await pan.focus(); await a.page.keyboard.press('ArrowRight'); await drawn(a); assert.ok(await f.locator('.cross').isVisible())
    await a.page.screenshot({ path: path.join(OUT, 'free-pick.png') })
    await a.page.keyboard.press('Enter'); assert.equal((await a.peek()).doc.free.steps.length, 3)
    await a.page.keyboard.press('Escape'); assert.equal(await f.locator('#pick').getAttribute('aria-pressed'), 'false')
    await a.page.mouse.click(...at(.3, .6)); assert.equal((await a.peek()).doc.free.steps.length, 3, 'no more')
    await a.page.keyboard.press('Control+z'); assert.equal((await a.peek()).doc.free.steps.length, 2)
    await f.fill('#place-q', '45,92 ; 6,87'); await f.click('#place-go'); await f.locator('.found li > button').first().click()
    doc = (await a.peek()).doc; assert.deepEqual([doc.free.steps[2].lat, doc.free.steps[2].lng, doc.free.steps[2].name], [45.92, 6.87, 'Step 3'])
    a.page.once('dialog', (d) => d.accept()); await f.click('[data-tab=page]'); await f.click('#remove-free')
    await f.waitForSelector('#new-free'); assert.equal(await rowOf(f, 'By hand').count(), 0)
    assert.deepEqual(a.problems, [])
  },
  async 'a blank poster without any step: an area, a title, a photo; Immich and Dawarich ask for the dates'() {
    const a = await blank({ name: 'Islande', locale: 'fr', theme: 'dark', before: places() }), f = a.frame
    await f.click('[data-tab=map]'); await f.fill('#place-q', 'Islande'); await f.click('#place-go'); await f.locator('.found li > button').first().click(); await a.ready()
    const { view } = (await a.peek()).doc
    await f.click('[data-tab=photos]'); await add(a, ['ronda-town'])
    await f.click('[data-tab=page]'); await f.selectOption('#format', 'a4'); await a.ready()
    const off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    await a.page.screenshot({ path: path.join(OUT, 'free-nosteps-dark.png') })
    await f.click('[data-tab=photos]'); await f.click('#immich'); await f.click('#ask-ok'); assert.ok(await f.locator('dialog .error').isVisible(), 'no dates, no search')
    await f.fill('#ask-from', '2026-06-04'); await f.fill('#ask-to', '2026-06-01'); await f.click('#ask-ok'); assert.match(await f.locator('dialog .error').innerText(), /fin est avant/)
    await f.fill('#ask-from', '2026-05-01'); await f.fill('#ask-to', '2026-05-20'); await f.click('#ask-ok'); await f.waitForSelector('.im-cell')
    await a.page.keyboard.press('Escape'); assert.deepEqual([(await a.peek()).doc.free.start, (await a.peek()).doc.free.end], ['2026-05-01', '2026-05-20'])
    await a.page.keyboard.press('Control+z'); assert.equal((await a.peek()).doc.free.start, null)
    await f.click('[data-tab=route]'); await f.locator('input[value=recorded]').check({ force: true }); await f.click('#dawarich')
    await f.fill('#ask-from', '2026-05-01'); await f.fill('#ask-to', '2026-05-20'); await f.click('#ask-ok'); await f.waitForFunction(() => __poster().recorded, null, { timeout: 15000 })
    await a.saved(); const { doc } = await a.peek(); assert.equal(doc.route.recorded.from, 'dawarich')
    assert.ok(view.s > 0)
    await f.click('#back'); await rowOf(f, 'Islande').locator('button').first().click(); await f.waitForFunction(() => globalThis.__poster?.()?.recorded, null, { timeout: 15000 }); await a.ready()
    assert.deepEqual((await a.peek()).doc, doc)
    a.page.once('dialog', (d) => d.accept()); await f.click('[data-tab=page]'); await f.click('#remove-free'); await f.waitForSelector('#new-free')
    assert.deepEqual(a.problems, [])
  },
  async 'a blank poster on a phone: created, steps searched and tapped, renamed, kept'() {
    const a = await blank({ name: 'Week-end', locale: 'fr', size: { width: 390, height: 844 }, formFactor: 'phone', before: places() }), f = a.frame
    await a.page.screenshot({ path: path.join(OUT, 'free-phone.png') })
    await f.click('#edit'); await find(a, 'Lyon'); await a.ready()
    const box = await f.locator('.pan').boundingBox()
    await f.click('#pick'); await a.page.mouse.click(box.x + box.width * .6, box.y + box.height * .35)
    assert.equal((await a.peek()).doc.free.steps.length, 2)
    await f.click('#pick'); await f.fill('#free-name', 'Week-end à Lyon')
    assert.equal(await f.locator('.bar h1').innerText(), 'Week-end à Lyon'); assert.equal((await a.peek()).doc.texts.title.text, 'Week-end à Lyon')
    await f.locator('#free-add').scrollIntoViewIfNeeded(); await a.page.screenshot({ path: path.join(OUT, 'free-phone-edit.png') })
    assert.ok(await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the screen')
    for (const b of await f.locator('.steps .order button').all()) assert.ok((await b.boundingBox()).x + (await b.boundingBox()).width <= 390)
    await f.click('#sheet-done'); await a.saved(); await f.click('#back')
    const row = rowOf(f, 'Week-end à Lyon'); await row.waitFor(); await a.page.screenshot({ path: path.join(OUT, 'free-phone-list.png') }); assert.match(await row.innerText(), /2 étapes/)
    a.page.once('dialog', (d) => d.accept()); await row.locator('[data-act=remove]').click(); await row.waitFor({ state: 'detached' })
    assert.deepEqual(a.problems, [])
  },
  async 'labels on the lines: all at once, then one; dragged, by keyboard, undone, found again, exported as shown'() {
    const a = await dev.open({ trip: 4, locale: 'fr' }), f = a.frame, each = async () => (await a.peek()).doc.route.each, icons = async () => (await a.peek()).labels.map((l) => l.icon), K = 'a4001'
    await a.ready()
    await f.click('[data-tab=page]'); await f.selectOption('#format', 'a4'); await a.ready()
    await f.click('[data-tab=route]')
    const plain = (await a.peek()).doc
    assert.equal(await f.locator('.grip[data-id^="leg:"]').count(), 0, 'none until asked for')
    await f.locator('#leg-show-none').focus(); await a.page.keyboard.press('ArrowRight'); await drawn(a)
    assert.equal(await f.evaluate(() => document.activeElement.id), 'leg-show-icon')
    assert.deepEqual(await icons(), ['plane', 'train', 'boat', 'car', 'plane'], 'what TREK knows')
    await a.page.keyboard.press('Control+z'); assert.deepEqual((await a.peek()).doc, plain)
    await a.page.keyboard.press('Control+y'); await drawn(a)
    let off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    // One line: another icon, a text, another place along the line.
    await f.click(`[data-leg="${K}"]`)
    assert.match(await f.locator('#leg-known').innerText(), /avion/)
    await f.locator('#leg-show-both').check({ force: true }); await f.fill('#leg-text', 'Vol 2 h'); await f.locator('#leg-icon-camper').check({ force: true }); await drawn(a)
    assert.deepEqual(await each(), { [K]: { show: 'both', text: 'Vol 2 h', icon: 'camper' } })
    assert.deepEqual(await icons(), ['camper', 'train', 'boat', 'car', 'plane'])
    await drag(a, legGrip(a, K), 60, 70)
    const moved = (await each())[K].at
    assert.ok(moved > .55 && moved < 1, `moved along the line: ${moved}`)
    await a.page.keyboard.press('Control+z'); assert.equal((await each())[K].at, undefined, 'one step to undo')
    await a.page.keyboard.press('Control+y'); assert.equal((await each())[K].at, moved)
    await legGrip(a, K).focus(); await a.page.keyboard.press('ArrowLeft'); await drawn(a); await a.page.keyboard.press('Shift+ArrowLeft')
    near((await each())[K].at, moved - .12)
    await legGrip(a, 'a4002').focus(); await a.page.keyboard.press('Delete'); await drawn(a)
    assert.deepEqual(await icons(), ['camper', 'boat', 'car', 'plane'])
    off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    // Found again as it was.
    await a.saved(); const saved = (await a.peek()).doc; await a.page.close()
    const b = await dev.open({ trip: 4, locale: 'en', theme: 'dark' }), g = b.frame
    await b.ready(); assert.deepEqual((await b.peek()).doc.route, saved.route)
    await g.click('[data-tab=map]'); await g.click('[data-style=theme_noir]'); await b.ready(); await g.click('[data-tab=route]')
    assert.deepEqual((await b.peek()).doc.route.legs, saved.route.legs)
    off = await exportAgainstEditor(b); assert.ok(off.page < 5, JSON.stringify(off))
    await g.click(`[data-leg="${K}"]`); await b.page.screenshot({ path: path.join(OUT, 'labels-one-dark.png') }); await g.click('#leg-like')
    assert.deepEqual(Object.keys((await b.peek()).doc.route.each), ['a4002'])
    await g.click('#leg-done'); await g.click('#leg-same'); assert.deepEqual((await b.peek()).doc.route.each, {})
    await g.locator('#leg-show-text').check({ force: true }); await g.fill('#leg-text', '850 km'); await drawn(b)
    assert.deepEqual((await b.peek()).labels.map((l) => [l.icon, l.words]), Array(5).fill([null, '850 km']))
    await b.page.keyboard.press('Escape')
    // A hidden line has no label and says so.
    await g.click(`[data-leg="${K}"]`); await g.locator('#leg-line-hidden').check({ force: true }); await drawn(b)
    assert.equal((await b.peek()).labels.length, 4)
    await b.saved()
    assert.deepEqual([...a.problems, ...b.problems], [])
  },
  async 'each line: its start, shape, colour, thickness, stroke and label; clicked on the poster, by keyboard, undone, exported, found again'() {
    const a = await dev.open({ trip: 35, locale: 'fr' }), f = a.frame, route = async () => (await a.peek()).doc.route, each = async () => (await route()).each
    await a.ready(); await f.click('[data-tab=page]'); await f.selectOption('#format', 'a4'); await a.ready(); await f.click('[data-tab=route]')
    const keys = await f.locator('[data-leg]').evaluateAll((l) => l.map((x) => x.dataset.leg)), first = 'a1000', [k1, k2, k3] = keys
    assert.equal(keys.length, 8); assert.equal(await f.getByText('Vers l’étape suivante').count(), 0, 'the old list is gone')
    const plain = (await a.peek()).doc
    // All from the first step, each with its own look.
    await f.click(`[data-leg=${k2}]`); assert.equal(await f.evaluate(() => document.activeElement.id), 'leg-done')
    assert.match(await f.locator('#leg-from option').first().innerText(), /^Étape précédente/)
    assert.equal(await f.locator(`#leg-from option[value="${k2}"]`).count(), 0, 'never from itself')
    await f.selectOption('#leg-from', first); await drawn(a)
    assert.deepEqual(await each(), { [k2]: { from: first } }); assert.match(await f.locator('#leg h2').innerText(), /^Porto →/)
    await a.page.keyboard.press('Control+z'); assert.deepEqual((await a.peek()).doc, plain, 'one step to undo'); await a.page.keyboard.press('Control+y')
    await f.locator('#leg-line-straight').focus(); await a.page.keyboard.press('ArrowRight'); await a.page.keyboard.press('ArrowLeft')
    await f.fill('#leg-color', '#1565c0'); await f.locator('#leg-width').fill('8'); await f.waitForSelector('#leg-undo-width')
    await f.locator('#leg-dash-dotted').check({ force: true }); await f.locator('#leg-show-both').check({ force: true }); await f.locator('#leg-icon-bike').check({ force: true }); await f.fill('#leg-text', 'À vélo'); await drawn(a)
    assert.deepEqual((await each())[k2], { from: first, line: 'straight', color: '#1565c0', width: 8, dash: 'dotted', show: 'both', icon: 'bike', text: 'À vélo' })
    await f.click('#leg-next'); await f.selectOption('#leg-from', first); await f.fill('#leg-color', '#2e7d32'); await f.locator('#leg-dash-dashed').check({ force: true }); await drawn(a)
    await a.page.screenshot({ path: path.join(OUT, 'leg-fr.png') })
    // One setting goes back, then all: the start stays.
    await f.click('#leg-undo-dash'); assert.equal((await each())[k3].dash, undefined); assert.equal(await f.locator('#leg-undo-dash').count(), 0)
    await f.click('#leg-like'); assert.deepEqual((await each())[k3], { from: first }); await a.page.keyboard.press('Control+z'); assert.equal((await each())[k3].color, '#2e7d32')
    await f.click('#leg-done'); assert.equal(await f.evaluate(() => document.activeElement.dataset.leg), k3)
    assert.match(await f.locator(`[data-leg=${k2}]`).innerText(), /personnalisé : forme, couleur, épaisseur, trait, étiquette, icône, texte/); assert.match(await f.locator(`[data-leg=${k1}]`).innerText(), /réglage général/)
    let off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    // A click on the line itself opens it; a drag from there still moves the map.
    const onLine = async (key, at) => { const q = await f.evaluate(({ key, at }) => { const p = __poster(), l = p.legs.find((x) => x.key === key), i = Math.round((l.path.length - 1) * at); const [m, n] = [l.path[i], l.path[Math.min(l.path.length - 1, i + 1)]]; const s = l.path.length === 2 ? { x: l.path[0].x + (l.path[1].x - l.path[0].x) * at, y: l.path[0].y + (l.path[1].y - l.path[0].y) * at } : { x: (m.x + n.x) / 2, y: (m.y + n.y) / 2 }, r = document.querySelector('.pan').getBoundingClientRect(), k = r.width / p.page.W; return [r.x + s.x * k, r.y + s.y * k] }, { key, at }); return q }
    await a.page.mouse.click(...await onLine(keys[4], .5)); await f.waitForSelector('#leg'); assert.equal(await f.evaluate(() => document.querySelector('.glow').hasAttribute('hidden')), false)
    assert.equal(await f.locator('#leg h2').innerText(), await f.evaluate((k) => { const l = __poster().legs.find((x) => x.key === k); return `${l.a.name} → ${l.b.name}` }, keys[4]))
    await f.locator('#leg-width').focus(); await a.page.keyboard.press('Escape'); assert.equal(await f.locator('#leg').count(), 0)
    // There and back, straight, one on the other: each click goes to the one under.
    for (const [k, from] of [[keys[4], keys[5]], [keys[5], keys[4]]]) { await f.click(`[data-leg=${k}]`); await f.selectOption('#leg-from', from); await f.locator('#leg-line-straight').check({ force: true }); await f.click('#leg-done') }
    const spot = await onLine(keys[5], .4), seen = []
    for (let i = 0; i < 3; i++) { await a.page.mouse.click(...spot); await f.waitForSelector('#leg h2'); seen.push(await f.locator('#leg h2').innerText()) }
    assert.ok(seen[0] !== seen[1] && seen[0] === seen[2], seen.join(' | '))
    await f.click('#leg-done')
    // The step it starts from is hidden: the step before takes over, and it is said.
    await f.locator(`[data-step=${first}] input[type=checkbox]`).uncheck(); await f.click(`[data-leg=${k3}]`)
    assert.ok(await f.locator('#leg-lost').isVisible()); assert.equal(await f.inputValue('#leg-from'), ''); await f.click('#leg-done')
    await f.locator(`[data-step=${first}] input[type=checkbox]`).check()
    await a.saved(); const { doc } = await a.peek()
    const b = await dev.open({ trip: 35, theme: 'dark' }), g = b.frame; await b.ready(); assert.deepEqual((await b.peek()).doc.route, doc.route)
    await g.click('[data-tab=map]'); await g.click('[data-style=theme_noir]'); await b.ready(); await g.click('[data-tab=route]')
    assert.deepEqual((await b.peek()).doc.route.each, doc.route.each, 'a theme leaves what was chosen line by line')
    off = await exportAgainstEditor(b); assert.ok(off.page < 5, JSON.stringify(off))
    await g.click('#leg-same'); assert.ok(Object.values((await b.peek()).doc.route.each).every((o) => Object.keys(o).join() === 'from'))
    // A recorded route: only the label is offered, with the reason.
    await g.locator('input[value=recorded]').check({ force: true }); await g.click('#dawarich'); await g.waitForFunction(() => __poster().recorded, null, { timeout: 15000 })
    await g.click(`[data-leg=${k2}]`); assert.ok(await g.locator('#leg-recorded').isVisible()); assert.equal(await g.locator('#leg-from, #leg-color, #leg-line-curve').count(), 0)
    await g.locator('#leg-show-icon').check({ force: true }); await drawn(b); assert.equal((await b.peek()).labels.length, 1)
    assert.deepEqual([...a.problems, ...b.problems], [])
  },
  async 'each line of a blank poster, on a phone: tapped, started from the first step, kept in another order'() {
    const a = await blank({ name: 'Étoile', locale: 'fr', size: { width: 390, height: 844 }, formFactor: 'phone', before: places() }), f = a.frame, each = async () => (await a.peek()).doc.route.each
    await f.click('#edit'); for (const q of ['Paris', 'Lyon', 'Annecy']) await find(a, q)
    const [p, l, n] = (await a.peek()).doc.free.steps.map((s) => s.key)
    await f.click('#sheet-done'); await f.click('#labels'); await a.ready()
    const q = await f.evaluate((key) => { const o = __poster(), x = o.legs.find((z) => z.key === key).path[16], r = document.querySelector('.pan').getBoundingClientRect(); return [r.x + x.x * r.width / o.page.W, r.y + x.y * r.width / o.page.W] }, n)
    await a.page.mouse.click(...q); assert.equal(await f.locator('#leg h2').innerText(), 'Lyon → Annecy')
    await f.selectOption('#leg-from', p); await f.locator('#leg-dash-dashed').check({ force: true }); await f.fill('#leg-color', '#00695c')
    assert.equal(await f.locator('#leg h2').innerText(), 'Paris → Annecy')
    assert.ok(await f.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await a.page.screenshot({ path: path.join(OUT, 'leg-phone.png') })
    await f.click('#sheet-done'); await f.click('#edit'); await f.click(`#down-${p}`)
    assert.deepEqual((await a.peek()).legs.map((x) => `${x.a.name}>${x.b.name}`), ['Lyon>Paris', 'Paris>Annecy'])
    await f.click(`#drop-${p}`); assert.deepEqual((await a.peek()).legs.map((x) => `${x.a.name}>${x.b.name}`), ['Lyon>Annecy']); assert.equal((await each())[n].from, undefined); assert.equal((await each())[n].dash, 'dashed')
    await f.click('#sheet-done'); await a.saved(); await f.click('#back'); const row = rowOf(f, 'Étoile'); await row.waitFor(); a.page.once('dialog', (d) => d.accept()); await row.locator('[data-act=remove]').click(); await row.waitFor({ state: 'detached' })
    assert.deepEqual(a.problems, [])
  },
  async 'labels on a recorded route, and on a phone: chosen, dragged with a finger, kept'() {
    const a = await dev.open({ trip: 33 }), f = a.frame
    await a.ready(); await f.click('[data-tab=route]')
    await f.locator('input[value=recorded]').check({ force: true }); await f.click('#dawarich'); await f.waitForFunction(() => __poster().recorded, null, { timeout: 15000 })
    await f.locator('#leg-show-icon').check({ force: true }); await drawn(a)
    assert.equal((await a.peek()).labels.length, 8)
    const off = await exportAgainstEditor(a); assert.ok(off.page < 5, JSON.stringify(off))
    await a.page.screenshot({ path: path.join(OUT, 'labels-recorded.png') }); await a.saved()
    const b = await dev.open({ trip: 34, locale: 'fr', size: { width: 390, height: 844 }, formFactor: 'phone' }), g = b.frame
    await b.ready(); assert.equal(await g.locator('.grip').count(), 0)
    await g.click('#labels'); await b.ready()
    await g.locator('#leg-show-both').check({ force: true }); await g.fill('#leg-text', '2 h'); await drawn(b)
    const labels = (await b.peek()).labels
    assert.equal(labels.length, 8)
    assert.equal(await g.locator('.grip').count(), 8, 'only the labels can be moved')
    await drag(b, legGrip(b, labels[5].key), -20, -14)
    assert.ok((await b.peek()).doc.route.each[labels[5].key].at != null)
    assert.equal(await g.locator('#leg h2').innerText(), 'Sevilla → Córdoba')
    assert.equal(await g.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await b.page.screenshot({ path: path.join(OUT, 'labels-phone.png') })
    await b.saved(); await g.click('#sheet-done'); assert.equal(await g.locator('.grip').count(), 0)
    const { route } = (await b.peek()).doc, c = await dev.open({ trip: 34 }); await c.ready()
    assert.deepEqual((await c.peek()).doc.route, route)
    assert.deepEqual([...a.problems, ...b.problems, ...c.problems], [])
  },
  async 'adding photos on a slow network: progress at once, photos one by one, the editor stays usable, one step to undo'() {
    const slow = slowly(350), a = await dev.open({ trip: 28, locale: 'fr', before: slow.on }), f = a.frame, names = ['lisbon-tram', 'sintra-pena', 'cordoba-arches', 'ronda-town']
    await a.ready()
    await watchJob(a)
    await f.setInputFiles('input[type=file][multiple]', names.map(sample))
    await f.waitForSelector('.job:not([hidden])', { timeout: 1000 })
    assert.match(await f.locator('.job .grow span').innerText(), /^Ajout en cours : 0 photo sur 4$/)
    assert.equal(await f.locator('.job-line').innerText(), await f.locator('.job .grow span').innerText(), 'also where it was started')
    assert.match(await f.locator('.notices > .sr').innerText(), /0 photo sur 4/)
    assert.ok(await f.getByRole('button', { name: 'Depuis cet ordinateur' }).isDisabled() && await f.locator('#immich').isDisabled())
    // A drop meanwhile adds nothing twice.
    await drop(a, 'sintra-window')
    assert.match(await f.locator('.status').innerText(), /encore en cours/)
    await f.waitForFunction(() => __poster().doc.photos.length === 1)
    await a.page.screenshot({ path: path.join(OUT, 'adding-1440-light.png') })
    assert.equal(await f.locator('.photos li').count(), 1)
    // The map moves and a text changes while the rest arrives.
    const before = (await a.peek()).doc
    await f.locator('.pan').focus(); await a.page.keyboard.press('ArrowLeft')
    await f.click('[data-tab=texts]'); await f.locator('[data-text=title] textarea').fill('Pendant l’ajout')
    assert.notEqual((await a.peek()).doc.view.x, before.view.x)
    assert.ok((await a.peek()).doc.photos.length < 4, 'still adding')
    await jobEnds(a)
    const { doc } = await a.peek(), log = await f.evaluate(() => jobLog)
    assert.deepEqual(doc.photos.map((p) => p.name), names, 'in the order chosen')
    assert.equal(doc.texts.title.text, 'Pendant l’ajout')
    assert.deepEqual([...new Set(log.map((x) => x.text))], [0, 1, 2, 3, 4].map((n) => `Ajout en cours : ${n} photo${n > 1 ? 's' : ''} sur 4`))
    assert.ok(log.every((x, i) => !i || x.value >= log[i - 1].value) && log.some((x) => x.value % .25 > .01), 'the bar goes forward, between photos too')
    assert.match(await f.locator('.notices > .sr').innerText(), /4 photos ajoutées/)
    // Undo: the title, the map, then the four photos together.
    await f.locator('.pan').focus()
    for (const n of [4, 4, 0]) { await a.page.keyboard.press('Control+z'); assert.equal((await a.peek()).doc.photos.length, n) }
    await a.page.keyboard.press('Control+y'); assert.equal((await a.peek()).doc.photos.length, 4)
    assert.ok(slow.most() <= 6, `${slow.most()} requests at once`)
    await a.saved()
    assert.deepEqual(a.problems, [])
  },
  async 'adding can be cancelled, by button or Ctrl+Z: no photo and no file is left'() {
    const slow = slowly(700), a = await dev.open({ trip: 29, locale: 'en', before: slow.on }), f = a.frame
    await a.ready()
    for (const how of ['button', 'undo', 'early']) {
      const was = (await a.peek()).doc
      slow.ids.length = 0
      await f.setInputFiles('input[type=file][multiple]', ['lisbon-tram', 'sintra-pena', 'cordoba-arches', 'ronda-town', 'ronda-bridge'].map(sample))
      if (how !== 'early') { const { rev } = await a.peek(); await f.waitForFunction((rev) => __poster().doc.photos.length >= 2 && __poster().rev > rev, rev); assert.ok(await f.locator('#stop-adding').isVisible()) } // the saved poster holds some of them
      const gone = a.page.waitForResponse(/asset\/delete/, { timeout: 25000 }) // after the last save, slow when other tests run too
      if (how === 'undo') { await f.locator('.pan').focus(); await a.page.keyboard.press('Control+z') } else { await f.locator('#stop-adding').waitFor(); if (how === 'early') await a.page.waitForResponse(/asset\/part/); await f.locator('#stop-adding').click() }
      assert.equal(await f.locator('.job:not([hidden])').count(), 0)
      assert.match(await f.locator('.status').innerText(), /Cancelled/)
      assert.deepEqual((await a.peek()).doc, was, how)
      await gone
      await new Promise((r) => setTimeout(r, 600))
      assert.deepEqual((await a.peek()).doc, was, `${how}: nothing comes late`)
      assert.ok(slow.ids.length)
      for (const id of slow.ids) assert.equal((await f.evaluate((id) => trek.invoke(`/asset?id=${id}`), id)).error, 'notFound', how)
      await a.saved()
      assert.deepEqual((await f.evaluate(() => trek.invoke('/trip?trip=29'))).poster?.doc.photos ?? [], [])
    }
    await add(a, ['lisbon-tram'])
    assert.equal((await a.peek()).doc.photos.length, 1)
    assert.deepEqual(a.problems, [])
  },
  async 'photos that fail are counted with the reason and do not stop the others; a short cut is made up for'() {
    let cut = 0
    const a = await dev.open({ trip: 30, locale: 'fr', theme: 'dark', before: async (p) => {
      await p.route(/\/asset$/, (r) => (r.request().postData().includes('sintra-pena') ? r.fulfill({ json: { ok: false, error: 'photoTooBig' } }) : r.continue()))
      await p.route(/\/asset\/part/, async (r) => { await new Promise((ok) => setTimeout(ok, 120)); return cut++ === 3 ? r.abort() : r.continue() })
    } }), f = a.frame
    await a.ready()
    await f.setInputFiles('input[type=file][multiple]', [
      { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') }, { name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a picture') },
      ...['lisbon-tram', 'sintra-pena', 'ronda-town'].map((n) => ({ name: `${n}.jpg`, mimeType: 'image/jpeg', buffer: fs.readFileSync(sample(n)) }))])
    await f.waitForFunction(() => /échec/.test(document.querySelector('.job .grow span')?.textContent) && __poster().doc.photos.length)
    await a.page.screenshot({ path: path.join(OUT, 'adding-1440-dark.png') })
    await jobEnds(a)
    assert.deepEqual((await a.peek()).doc.photos.map((p) => p.name), ['lisbon-tram', 'ronda-town'])
    const said = await f.locator('.status').innerText()
    assert.match(said, /^3 photos n’ont pas été ajoutées : /)
    for (const x of ['notes.txt (ce n’est pas une image)', 'broken.jpg (ce navigateur ne sait pas lire ce format)', 'sintra-pena.jpg (la photo est trop lourde)']) assert.ok(said.includes(x), `${x} in ${said}`)
    await a.page.screenshot({ path: path.join(OUT, 'adding-failed-dark.png') })
    assert.ok(cut > 4)
    await a.saved()
    assert.deepEqual(a.problems.filter((x) => !/ERR_/.test(x)), [])
  },
  async 'waiting for photos shows everywhere: a single one, trip files, a phone opening a poster, Immich, less motion'() {
    const slow = slowly(250), a = await dev.open({ trip: 31, locale: 'fr', before: async (p) => { await slow.on(p); await p.route(/\/api\/file\?/, async (r) => { await new Promise((ok) => setTimeout(ok, 700)); return r.continue() }) } }), f = a.frame
    await a.ready()
    await drop(a, 'lisbon-tram')
    await f.waitForSelector('.job:not([hidden])', { timeout: 1000 })
    assert.equal(await f.locator('.job .grow span').innerText(), 'Ajout de la photo…')
    assert.notEqual(await f.locator('.job .spin').evaluate((e) => getComputedStyle(e).animationName), 'none')
    await a.page.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await f.locator('.job .spin').evaluate((e) => getComputedStyle(e).animationName), 'none')
    await jobEnds(a)
    await f.getByRole('button', { name: 'Depuis les fichiers du voyage' }).click(); await f.getByRole('button', { name: 'Tout sélectionner' }).click(); await f.getByRole('button', { name: 'Ajouter 2 photos' }).click()
    assert.match(await f.locator('.job .grow span').innerText(), /0 photo sur 2/)
    await jobEnds(a)
    const { doc } = await a.peek()
    assert.deepEqual(doc.photos.slice(1).map((p) => [p.name, p.step]), [['cordoba-mihrab.jpg', 'a1006'], ['ronda-bridge.jpg', 'a1008']])
    await a.saved()
    // The editor left while photos are on their way: those shown stay, the others are not kept.
    await f.setInputFiles('input[type=file][multiple]', ['sintra-pena', 'ronda-town', 'cordoba-arches'].map(sample))
    await f.waitForFunction(() => __poster().doc.photos.length === 4)
    const gone = a.page.waitForResponse(/asset\/delete/, { timeout: 25000 }) // after the last save, slow when other tests run too
    await a.page.evaluate(() => { const was = window.ctx; window.ctx = () => ({ ...was(), tripId: '2' }); window.postCtx() })
    await gone
    for (const [theme, formFactor, size] of [['light', 'phone', { width: 390, height: 844 }], ['dark', 'phone', { width: 390, height: 844 }]]) {
      const b = await dev.open({ trip: 31, locale: 'fr', theme, formFactor, size, before: (p) => p.route(/\/api\/(asset|file)\?/, async (r) => { await new Promise((ok) => setTimeout(ok, 900)); return r.continue() }) })
      await b.frame.waitForFunction(() => /Chargement des photos : 1 sur 4/.test(document.querySelector('.status:not([hidden])')?.textContent))
      await b.page.screenshot({ path: path.join(OUT, `opening-390-${theme}.png`) })
      await b.ready()
      assert.equal((await b.peek()).doc.photos.length, 4)
      assert.equal(await b.frame.evaluate(() => /Chargement/.test(document.querySelector('.status:not([hidden])')?.textContent)), false)
      assert.deepEqual(b.problems, []); await b.page.close()
    }
    const c = await dev.open({ trip: 32, locale: 'fr', before: (p) => p.route(/\/api\/immich\/(search|thumbs)/, async (r) => { await new Promise((ok) => setTimeout(ok, 900)); return r.continue() }) }), g = c.frame
    await c.ready()
    await g.click('#immich'); await g.waitForSelector('.im-end .wait')
    await g.waitForSelector('.im-cell:not([data-thumb])')
    assert.equal(await g.locator('.im-cell').first().evaluate((e) => getComputedStyle(e).animationName), 'thumb')
    await c.page.screenshot({ path: path.join(OUT, 'immich-loading.png') })
    await g.waitForSelector('.im-cell[data-thumb=ok]')
    assert.equal(await g.locator('.im-cell[data-thumb=ok]').first().evaluate((e) => getComputedStyle(e).animationName), 'none')
    assert.deepEqual([...a.problems, ...c.problems], [])
  },
  async 'the version of the manifest is shown on every screen, never in the way, and not on the poster'() {
    const views = [[null, 1300, 'light'], [null, 390, 'dark'], [1, 1440, 'light'], [1, 1440, 'dark'], [1, 700, 'light'], [1, 390, 'light'], [1, 390, 'dark']]
    for (const [trip, width, theme] of views) {
      const name = `${trip ? 'editor' : 'trips'}-${width}-${theme}`, a = await dev.open({ trip, theme, locale: theme === 'dark' ? 'fr' : 'en', size: { width, height: 844 }, formFactor: width < 640 ? 'phone' : undefined }), f = a.frame
      if (trip) await a.ready(); else await f.waitForSelector('.trips button')
      const tag = f.locator('.version'), box = await tag.boundingBox()
      assert.equal(await tag.locator('[aria-hidden]').innerText(), `v${VERSION}`, name)
      assert.equal(await tag.getAttribute('title'), `Trip Poster, version ${VERSION}`)
      assert.match(await f.locator('body').ariaSnapshot(), new RegExp(`Trip Poster, version ${VERSION.replaceAll('.', '\\.')}`), name)
      assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height < 844, name)
      assert.equal(await f.locator('.paper .version').count(), 0)
      for (const b of await f.locator('button:visible, h1').all()) { const r = await b.boundingBox(); assert.ok(r.x + r.width <= box.x + .5 || box.x + box.width <= r.x + .5 || r.y + r.height <= box.y + .5 || box.y + box.height <= r.y + .5, `${name}: over a button or the title`) }
      // The background as really shown, just left of the version: the frame itself is see-through.
      const shown = [...await a.page.screenshot({ clip: { x: Math.floor(box.x) - 2, y: Math.floor(box.y + box.height / 2), width: 1, height: 1 } })]
      const contrast = await tag.evaluate(async (el, png) => {
        const x = document.createElement('canvas').getContext('2d')
        const light = () => [...x.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => (v / 255 <= .04045 ? v / 255 / 12.92 : ((v / 255 + .055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0)
        x.drawImage(await createImageBitmap(new Blob([new Uint8Array(png)])), 0, 0); const q = light()
        x.fillStyle = getComputedStyle(el).color; x.fillRect(0, 0, 1, 1); const p = light()
        return (Math.max(p, q) + .05) / (Math.min(p, q) + .05)
      }, shown)
      console.log(`     ${name}: contrast ${contrast.toFixed(1)}`)
      assert.ok(contrast >= 4.5, `${name}: contrast ${contrast.toFixed(2)}`)
      await a.page.screenshot({ path: path.join(OUT, `version-${name}.png`) })
      assert.deepEqual(a.problems, []); await a.page.close()
    }
  },
  async 'shapes: each applied, exported as shown, undone; the map moves inside; “None” brings the framing back'() {
    const a = await dev.open({ trip: 27, locale: 'fr' }), f = a.frame
    await a.ready()
    await add(a, ['lisbon-tram'])
    await f.click('[data-tab=page]'); await f.selectOption('#format', 'a4'); await a.ready()
    await f.click('[data-tab=shape]')
    const was = (await a.peek()).doc
    await f.locator('#shape-none').focus(); await a.page.keyboard.press('ArrowRight'); await a.page.keyboard.press('Enter')
    assert.equal((await a.peek()).doc.shape.kind, 'rounded')
    await a.page.keyboard.press('Control+z'); assert.deepEqual((await a.peek()).doc, was)
    for (const kind of ['heart', 'world', 'star']) {
      if (kind === 'world') { await f.click('[data-tab=page]'); await f.locator('label:has(#credit-top)').click(); assert.equal((await a.peek()).doc.credit, 'top'); await f.click('[data-tab=shape]') }
      await f.click(`[data-shape=${kind}]`); await a.ready()
      const off = await exportAgainstEditor(a); assert.ok(off.page < 5 && off.photos.every((x) => x < 10), `${kind}: ${JSON.stringify(off)}`)
      const before = (await a.peek()).doc, pan = await f.locator('.pan').boundingBox(), x = pan.x + pan.width / 2, y = pan.y + pan.height * .4
      await a.page.mouse.move(x, y); await a.page.mouse.down(); await a.page.mouse.move(x + 30, y + 10, { steps: 3 }); await a.page.mouse.up(); await a.ready()
      const after = (await a.peek()).doc
      if (kind === 'world') assert.deepEqual(after, before, 'the world stays')
      else assert.notEqual(after.view.x, before.view.x)
    }
    await a.saved(); const saved = (await a.peek()).doc; await a.page.close()
    const b = await dev.open({ trip: 27, locale: 'fr' })
    await b.ready(); assert.deepEqual((await b.peek()).doc, saved)
    await b.frame.click('[data-tab=shape]'); await b.frame.locator('#shape-line').uncheck(); assert.equal((await b.peek()).doc.shape.line, false)
    await b.frame.click('[data-shape=none]')
    const back = (await b.peek()).doc
    assert.deepEqual([back.shape, back.view], [null, was.view]); near(back.photos[0].x, was.photos[0].x); near(back.photos[0].y, was.photos[0].y)
    assert.deepEqual([...a.problems, ...b.problems], [])
  },
  async 'the photos follow the map: dragged, zoomed, framed again, one step to undo'() {
    const a = await dev.open({ trip: 26 }), f = a.frame, spots = async () => (await a.peek()).doc.photos.map((p) => [p.x, p.y])
    await a.ready()
    await add(a, ['lisbon-tram', 'ronda-town'])
    const first = (await a.peek()).doc, was = await spots(), box = await grip(a, 0).boundingBox(), pan = await f.locator('.pan').boundingBox()
    const x = pan.x + pan.width / 2, y = pan.y + 90
    await a.page.mouse.move(x, y); await a.page.mouse.down(); await a.page.mouse.move(x + 40, y + 20, { steps: 4 }); await a.page.mouse.move(x + 90, y + 50, { steps: 4 }); await a.page.mouse.up()
    await a.ready(); await drawn(a)
    const now = await spots(), shown = await grip(a, 0).boundingBox()
    near(shown.x - box.x, 90, 2); near(shown.y - box.y, 50, 2)
    near(now[1][0] - was[1][0], now[0][0] - was[0][0]); near(now[1][1] - was[1][1], now[0][1] - was[0][1])
    await a.page.keyboard.press('Control+z'); assert.deepEqual((await a.peek()).doc, first)
    await a.page.mouse.move(x, y + 200); await a.page.mouse.wheel(0, -300); await a.ready()
    assert.notDeepEqual(await spots(), was)
    await f.click('[data-tab=map]'); await f.getByText('Frame the trip', { exact: true }).click(); await a.ready()
    ;(await spots()).forEach((p, i) => { near(p[0], was[i][0]); near(p[1], was[i][1]) })
    const off = await exportAgainstEditor(a); assert.ok(off.page < 5 && off.photos.every((v) => v < 10), JSON.stringify(off))
    assert.deepEqual(a.problems, [])
  },
  async 'a poster saved with the former framed style: opens, exported as shown, edited, undone, saved'() {
    const made = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'posters/framed-0.8.0.json'))).posters, first = await dev.open({ trip: 25, locale: 'fr' })
    await first.ready(); await add(first, ['lisbon-tram', 'ronda-town']); await first.saved()
    const start = (await first.peek()).doc
    // The look of the framed poster, on this trip and with photos the server really has.
    const { style, border, borderColor, band, route, texts, labels, rule, kept } = made.fromTheme
    const old = { ...start, style, border, borderColor, band, route, labels, rule, kept, texts: { ...texts, title: { ...texts.title, text: 'Mon titre' } } }
    await first.frame.evaluate((doc) => trek.invoke('/poster', { method: 'POST', body: { trip: 25, rev: __poster().rev, doc } }), old)
    await first.page.close()
    const a = await dev.open({ trip: 25, locale: 'fr' }), f = a.frame
    await a.ready()
    const { doc } = await a.peek()
    assert.deepEqual([doc.style, doc.border, doc.texts.title.text, doc.view, doc.photos.length], ['theme_noir', 50, 'Mon titre', start.view, 2])
    const off = await exportAgainstEditor(a); assert.ok(off.page < 5 && off.photos.every((x) => x < 10), JSON.stringify(off))
    await f.click('[data-tab=shape]'); assert.equal(await f.getByText('Carte encadrée').count(), 0)
    await f.click('[data-tab=map]'); assert.equal(await f.locator('#style-theme_noir').getAttribute('aria-pressed'), 'true')
    await f.click('[data-style=light]'); assert.equal((await a.peek()).doc.border, 50)
    await a.page.keyboard.press('Control+z'); assert.deepEqual((await a.peek()).doc, doc)
    await f.click('[data-tab=page]'); await f.getByText('Aucune', { exact: true }).click(); assert.equal((await a.peek()).doc.border, 0)
    await f.getByText('Large', { exact: true }).click(); assert.equal((await a.peek()).doc.border, 52)
    await a.saved(); const saved = (await a.peek()).doc; await a.page.close()
    const b = await dev.open({ trip: 25, locale: 'fr' })
    await b.ready(); assert.deepEqual((await b.peek()).doc, saved)
    assert.deepEqual([...a.problems, ...b.problems], [])
  },
  async 'GPS position: a dot where the photo was taken, one step to undo, a step chosen by hand, export'() {
    const a = await dev.open({ trip: 23, locale: 'fr' }), f = a.frame
    await a.ready()
    await add(a, ['cordoba-arches', 'sintra-cloister'])
    assert.ok(await f.locator('#gps').isChecked())
    const first = (await a.peek()).doc
    await f.locator('#gps').uncheck(); await f.locator('#gps').check()
    const on = (await a.peek()).doc
    await a.page.keyboard.press('Control+z'); assert.equal((await a.peek()).doc.gps, false)
    await a.page.keyboard.press('Control+z'); assert.deepEqual((await a.peek()).doc, first)
    await a.page.keyboard.press('Control+y'); await a.page.keyboard.press('Control+y'); assert.deepEqual((await a.peek()).doc, on)
    const off = await exportAgainstEditor(a); assert.ok(off.page < 5 && off.photos.every((x) => x < 10), JSON.stringify(off))
    await grip(a, 1).focus(); assert.match(await f.locator('#no-gps').innerText(), /pas de position GPS/)
    await grip(a, 0).focus(); assert.ok(await f.locator('#gps-own').isChecked())
    await f.locator('.field:has(label:text-is("Étape")) select').selectOption('a1000')
    assert.equal(await f.locator('#gps-own').isChecked(), false, 'a step chosen by hand wins')
    await f.locator('#gps-own').check(); await a.saved()
    await a.page.screenshot({ path: path.join(OUT, 'gps-fr.png') })
    assert.deepEqual(a.problems, [])
  },
  'themes 1 to 17, first third: applied, undone, exported as shown': themeCase(0),
  'themes 1 to 17, second third: applied, undone, exported as shown': themeCase(1),
  'themes 1 to 17, last third: applied, undone, exported as shown': themeCase(2),
  async 'a theme: the whole look, by keyboard, in French; the former look comes back'() {
    const a = await dev.open({ trip: 3, locale: 'fr' }), f = a.frame
    await a.ready()
    await add(a, ['lisbon-tram'])
    await f.click('[data-tab=route]'); await f.locator('.field:has(label:text-is("Couleur")) input[type=color]').first().fill('#0055aa')
    await f.click('[data-tab=map]')
    const before = (await a.peek()).doc
    await f.locator('#style-theme_autumn').focus()
    await a.page.keyboard.press('ArrowRight'); await a.page.keyboard.press('ArrowLeft')
    assert.equal((await a.peek()).doc.style, 'light', 'the arrows only move')
    await a.page.keyboard.press('Enter'); await a.ready()
    assert.equal(await f.evaluate(() => document.activeElement.id), 'style-theme_autumn')
    assert.match(await f.locator('.status').innerText(), /mises de côté/)
    const { doc } = await a.peek()
    assert.equal(doc.route.color, '#ff3b30')
    assert.deepEqual([doc.view, doc.steps, doc.texts.title.text], [before.view, before.steps, before.texts.title.text])
    await f.click('[data-tab=texts]')
    assert.match(await f.locator('#coords').innerText(), /^\d+,\d{4}° N \/ \d+,\d{4}° E/)
    assert.equal(await f.locator('[data-text=dates] input').first().inputValue(), '3–7 avril 2026')
    await f.locator('[data-text=coords] input[type=checkbox]').first().uncheck(); await drawn(a)
    assert.equal(await f.locator('.grip[data-id="text:coords"]').count(), 0)
    // The text block keeps clear of the credit line, whatever is written.
    await f.locator('[data-text=description] textarea').fill('Une longue description. '.repeat(14)); await drawn(a)
    const paper = await f.locator('.paper').boundingBox()
    for (const b of await Promise.all((await f.locator('.grip[data-id^="text:"]').all()).map((g) => g.boundingBox()))) assert.ok(b.y + b.height <= paper.y + paper.height * (1 - 30 / 1414) + 1)
    await a.saved(); const saved = (await a.peek()).doc; await a.page.close()
    // Reopened in English: the dates follow, nothing else changes.
    const b = await dev.open({ trip: 3 })
    await b.ready()
    const again = (await b.peek()).doc
    assert.equal(again.texts.dates.text, 'April 3 – 7, 2026')
    assert.deepEqual({ ...again, texts: { ...again.texts, dates: saved.texts.dates } }, saved)
    await b.frame.click('[data-tab=map]'); await b.frame.click('[data-style=light]'); await b.ready()
    const { kept, ...back } = (await b.peek()).doc, { kept: _, ...first } = before
    assert.deepEqual({ ...back, texts: null }, { ...first, texts: null })
    for (const [k, t] of Object.entries(back.texts)) assert.deepEqual([t.font, t.color, t.size, t.align, t.caps, t.on], [first.texts[k].font, first.texts[k].color, first.texts[k].size, first.texts[k].align, first.texts[k].caps, first.texts[k].on], k)
    await b.frame.click('[data-style=theme_autumn]')
    assert.equal((await b.peek()).doc.texts.coords.on, false, 'the theme too is found again as it was left')
    assert.deepEqual([...a.problems, ...b.problems], [])
  },
  async 'photos go to their step without overlap, a dragged photo is found again at the same place'() {
    const a = await dev.open()
    await a.ready()
    await add(a, ['lisbon-tram', 'sintra-pena', 'sintra-cloister', 'cordoba-arches', 'ronda-town'])
    let { doc } = await a.peek()
    // By position, position, date, position, position.
    assert.deepEqual(doc.photos.map((p) => p.step), ['a1002', 'a1003', 'a1003', 'a1006', 'a1008'])
    const boxes = await Promise.all(doc.photos.map((_, i) => grip(a, i).boundingBox()))
    boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => assert.ok(p.x + p.width <= q.x + 1 || q.x + q.width <= p.x + 1 || p.y + p.height <= q.y + 1 || q.y + q.height <= p.y + 1, 'photos overlap')))
    const was = doc.photos[0]
    await drag(a, grip(a), 140, 90)
    doc = (await a.peek()).doc
    assert.ok(doc.photos[0].x - was.x > 100 && doc.photos[0].y - was.y > 50, 'the photo followed the pointer')
    await a.saved()
    const shown = await grip(a).boundingBox()
    await a.page.close()
    const b = await dev.open()
    await b.ready()
    assert.deepEqual((await b.peek()).doc, doc)
    const again = await grip(b).boundingBox()
    near(again.x, shown.x, 1); near(again.y, shown.y, 1)
    assert.deepEqual(b.problems, [])
    // Keyboard: arrows move, Delete removes, undo brings back.
    await grip(b).focus()
    await b.page.keyboard.press('ArrowRight'); await b.page.keyboard.press('Shift+ArrowUp')
    const moved = (await b.peek()).doc.photos[0]
    near(moved.x, doc.photos[0].x + 5); near(moved.y, doc.photos[0].y - 25)
    await b.page.keyboard.press('Delete')
    assert.equal((await b.peek()).doc.photos.length, 4)
    await b.page.keyboard.press('Control+z')
    assert.equal((await b.peek()).doc.photos.length, 5)
    await b.page.keyboard.press('Control+z')
    near((await b.peek()).doc.photos[0].x, doc.photos[0].x)
    await b.page.keyboard.press('Control+y')
    near((await b.peek()).doc.photos[0].x, moved.x)

    // Shape, crop, rotation, corner, trip files.
    await grip(b, 1).focus()
    await b.frame.selectOption('select[name=shape]', 'circle')
    await drawn(b)
    const c = await grip(b, 1).boundingBox()
    near(c.width, c.height, 1.5)
    const corner = grip(b, 1).locator('[data-c=se]')
    await drag(b, corner, 40, 40)
    assert.ok((await b.peek()).doc.photos[1].size > doc.photos[1].size)
    await drag(b, grip(b, 1).locator('[data-c=rot]'), 60, 20)
    assert.notEqual((await b.peek()).doc.photos[1].rot, 0)
    await b.frame.getByRole('button', { name: 'Done' }).click()
    await b.frame.getByRole('button', { name: 'From the trip’s files' }).or(b.frame.getByRole('button', { name: "From the trip's files" })).click()
    assert.equal(await b.frame.locator('.files input').count(), 2, 'pictures only')
    await b.frame.locator('.files input').first().check()
    await b.frame.getByRole('button', { name: 'Add 1' }).click()
    await b.frame.waitForFunction(() => __poster().doc.photos.length === 6)
    assert.equal((await b.peek()).doc.photos[5].step, 'a1006', 'a file linked to a place goes to its step')

    // Export: a real PDF of the right size, then a PNG.
    await b.frame.click('[data-tab=page]')
    await b.frame.selectOption('#format', 'a4')
    await b.ready(); await b.saved()
    const { res, pdf } = await makePdf(b.frame, async (res) => ({ res, pdf: Buffer.from(await res.arrayBuffer()) }))
    assert.equal(res.status, 200); assert.equal(res.headers.get('content-type'), 'application/pdf')
    fs.writeFileSync(path.join(OUT, 'test-a4.pdf'), pdf)
    const head = pdf.toString('latin1')
    assert.match(head, /^%PDF-/); assert.match(head, /\/MediaBox ?\[ ?0 0 595\.\d+ 841\.\d+ ?\]/); assert.match(head, /\/Width 2480/); assert.match(head, /\/Height 350[78]/); assert.match(head.slice(-10), /%%EOF/)
    await b.frame.getByRole('button', { name: 'Close' }).click()
    await b.frame.click('#export'); await b.frame.locator('dialog input[value=png]').check({ force: true }); await b.frame.click('#make')
    await b.frame.waitForSelector('#png', { timeout: 60000 })
    assert.deepEqual(await b.frame.evaluate(async () => { const i = document.getElementById('png'); await i.decode(); return [i.naturalWidth, i.naturalHeight].map((v, k) => Math.abs(v - [2480, 3508][k]) <= 1) }), [true, true])
    assert.deepEqual(b.problems, [])
  },
  async 'empty trip in French: it says so, and still makes a poster'() {
    const a = await dev.open({ trip: 2, locale: 'fr' })
    await a.ready()
    assert.match(await a.frame.locator('.status').innerText(), /aucun lieu sur la carte/)
    assert.equal(await a.frame.locator('.grip').count(), 1)
    await a.frame.click('#export')
    assert.equal(await a.frame.locator('#make').isEnabled(), true)
    assert.deepEqual(a.problems, [])
  },
  async 'recorded route from Dawarich and from a GPX file'() {
    const a = await dev.open({ trip: 11 })
    await a.ready()
    await a.frame.click('[data-tab=route]')
    await a.frame.locator('input[value=recorded]').check({ force: true })
    await a.frame.click('#dawarich')
    await a.frame.waitForFunction(() => __poster().recorded, null, { timeout: 15000 })
    let p = await a.peek()
    assert.equal(p.doc.route.recorded.from, 'dawarich')
    assert.deepEqual(p.recorded.map((s) => s.m), [...Array(8).fill('g'), 'f'], 'eight drives, one flight')
    assert.equal(p.recorded.at(-1).p.length, 2)
    assert.ok(dev.seen.length && dev.seen.every((s) => s.auth === 'Bearer made-up-key' && !s.url.includes('made-up-key')))
    assert.ok(!(await a.frame.evaluate(() => document.documentElement.outerHTML + JSON.stringify(__poster()))).includes('made-up-key'), 'the key never reaches the page')
    await a.saved(); await a.page.screenshot({ path: path.join(OUT, 'recorded.png') })
    await a.page.close()
    const b = await dev.open({ trip: 11 })
    await b.ready()
    assert.equal((await b.peek()).recorded.length, 9, 'kept with the poster')
    await b.frame.click('[data-tab=route]')
    await b.frame.setInputFiles('input[accept^=".gpx"]', { name: 'drive.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx()) })
    await b.frame.waitForFunction(() => __poster().doc.route.recorded?.from === 'gpx', null, { timeout: 15000 })
    assert.equal((await b.peek()).recorded.filter((s) => s.m === 'g').length, 8)
    assert.deepEqual(b.problems, [])

    // Starting over asks first.
    await b.frame.click('[data-tab=page]')
    const startOver = async (answer) => { b.page.once('dialog', (d) => d[answer]()); await b.frame.getByRole('button', { name: 'Start over' }).click() }
    await startOver('dismiss')
    await b.page.waitForTimeout(400)
    assert.equal((await b.peek()).doc.route.source, 'recorded', 'nothing lost after a no')
    await startOver('accept')
    await b.frame.waitForFunction(() => __poster()?.doc.route.source === 'plan', null, { timeout: 10000 })
  },
  async 'Immich: photos of the trip are picked, added, moved, found again without Immich, and exported'() {
    const { immich } = dev, a = await dev.open({ trip: 17 }), f = a.frame
    await a.ready()
    await f.click('#immich')
    await f.waitForFunction(() => document.querySelectorAll('.im-cell[data-thumb=ok]').length >= 12)
    assert.deepEqual(await f.evaluate(() => [document.getElementById('im-from').value, document.getElementById('im-to').value]), ['2026-05-01', '2026-05-14'])
    assert.equal(await f.locator('#im-add').isDisabled(), true)
    const asked = () => immich.seen.filter((s) => s.url.includes('size=thumbnail')).length
    assert.ok(asked() < 150, `only what is in sight is asked for (${asked()})`)
    // Scrolling brings the rest, page after page.
    const body = f.locator('.im-body')
    await body.hover()
    for (let i = 0; i < 60 && !(await f.locator('.im-cell[title^="last-night"]').count()); i++) { await a.page.mouse.wheel(0, 2500); await a.page.waitForTimeout(60) }
    assert.equal(await f.locator('.im-cell').count(), 423)
    assert.match(await f.locator('.im-foot').innerText(), /1 photo belonging to someone else/)
    await f.evaluate(() => { document.querySelector('.im-body').scrollTop = 0 })
    await a.page.waitForTimeout(400)
    await a.page.screenshot({ path: path.join(OUT, 'immich.png') })

    // Mouse, Shift for a range, keyboard.
    const cell = (i) => f.locator('.im-cell').nth(i), count = () => f.locator('#im-count').innerText()
    await cell(1).click(); await cell(4).click({ modifiers: ['Shift'] })
    assert.equal(await count(), '4 photos selected')
    await cell(4).click()
    await cell(0).focus()
    await a.page.keyboard.press('ArrowRight'); await a.page.keyboard.press('ArrowRight'); await a.page.keyboard.press('Space')
    assert.equal(await count(), '2 photos selected')
    await a.page.keyboard.press('ArrowDown')
    assert.ok(await f.evaluate(() => document.activeElement.getBoundingClientRect().top > document.querySelector('.im-cell').getBoundingClientRect().top + 40))
    assert.equal(await f.locator('.im-grid [tabindex="0"]').count(), 1, 'one Tab stop')
    // Another choice keeps what was selected: the album, the favourites, one day.
    await f.selectOption('#im-album', { label: 'Best of (3)' })
    await f.waitForFunction(() => document.querySelectorAll('.im-cell').length === 3)
    assert.equal(await f.inputValue('#im-from'), '')
    await f.selectOption('#im-album', '')
    await f.waitForFunction(() => document.querySelectorAll('.im-cell').length > 100)
    assert.equal(await f.inputValue('#im-from'), '2026-05-01')
    await f.check('#im-favourites')
    await f.waitForFunction(() => document.querySelectorAll('.im-cell').length === 7)
    await f.uncheck('#im-favourites')
    await f.fill('#im-from', '2026-05-13'); await f.locator('#im-from').blur()
    await f.locator('.im-cell[title^="ronda.heic"]').click()
    assert.equal(await count(), '3 photos selected')
    assert.equal(await f.locator('#im-add').innerText(), 'Add 3 photos')
    await f.click('#im-add')
    await f.waitForFunction(() => __poster().doc.photos.length === 3 && !document.querySelector('.job:not([hidden])'), null, { timeout: 40000 })
    let { doc } = await a.peek()
    // By position even against the date, by date without a position, by position; the HEIC one through Immich's conversion.
    assert.deepEqual(doc.photos.map((p) => [p.name, p.step, Math.max(p.w, p.h)]), [['IMG_0001', 'a1003', 2200], ['IMG_0003', 'a1000', 2200], ['ronda', 'a1008', 2200]])
    assert.ok(doc.photos.every((p) => p.src.asset && p.src.immich))
    await drag(a, grip(a), 60, 50)
    doc = (await a.peek()).doc
    await a.saved()
    await f.getByRole('button', { name: 'Done' }).click()
    await f.click('#immich')
    await f.waitForSelector('.im-cell[data-used]')
    await a.page.close()
    assert.deepEqual(a.problems, [])

    // Immich is gone: the poster does not need it.
    immich.state.down = true
    const b = await dev.open({ trip: 17 }), g = b.frame
    await b.ready()
    assert.deepEqual((await b.peek()).doc, doc)
    await g.click('#immich')
    await g.getByText('Immich could not be reached.').waitFor()
    immich.state.down = false; immich.state.keys = {}
    await g.locator('.im-message button').click()
    await g.getByText('Immich refused the API key').waitFor()
    immich.state.keys = { 'made-up-immich-key': ['asset.read', 'user.read', 'asset.view'] }
    await g.locator('.im-message button').click()
    await g.waitForSelector('.im-cell')
    assert.match(await g.locator('dialog').innerText(), /album\.read/)
    immich.state.keys = { 'made-up-immich-key': ['asset.read', 'user.read', 'asset.view', 'album.read'] }
    await g.locator('.im-cell[title^="IMG_0009"]').click(); await g.click('#im-add')
    await g.waitForFunction(() => __poster().doc.photos.length === 4)
    await g.getByText('added in Immich’s reduced version').waitFor()
    // A sharper version, once the key allows it.
    await grip(b, 3).focus()
    assert.ok(Number(await g.locator('[data-dpi]').getAttribute('data-dpi')) < 150)
    immich.state.keys = { 'made-up-immich-key': ['asset.read', 'user.read', 'asset.view', 'album.read', 'asset.download'] }
    await g.click('#sharper')
    await g.waitForFunction(() => __poster().doc.photos[3].w >= 1400 || __poster().doc.photos[3].h >= 1400)
    assert.ok(Number(await g.locator('[data-dpi]').getAttribute('data-dpi')) > 150)
    immich.state.down = true
    await b.saved(); await b.ready()
    const pdf = await makePdf(g, (r) => r.arrayBuffer())
    immich.state.down = false
    assert.ok(Buffer.from(pdf).subarray(0, 5).toString() === '%PDF-' && pdf.byteLength > 500000)
    fs.writeFileSync(path.join(OUT, 'test-immich-a3.pdf'), Buffer.from(pdf))
    assert.ok(!(await g.evaluate(() => document.documentElement.outerHTML + JSON.stringify(__poster()))).includes('made-up-immich-key'), 'the key never reaches the page')
    assert.deepEqual(b.problems, [])
  },
  async 'without the map host: a clear message, no export, and a retry that works'() {
    const a = await dev.open({ trip: 12, offline: true })
    await a.frame.waitForFunction(() => document.getElementById('app').dataset.map === 'failed', null, { timeout: 30000 })
    assert.match(await a.frame.locator('.status').innerText(), /map/i)
    await a.frame.click('#export')
    assert.equal(await a.frame.locator('#make').isDisabled(), true)
    await a.frame.getByRole('button', { name: 'Close' }).click()
    await a.page.unrouteAll()
    await a.frame.locator('.status button').click()
    await a.ready()
  },
  async 'a failed save says so and can be sent again'() {
    const a = await dev.open({ trip: 13, before: (p) => p.route('**/api/poster', (r) => r.abort()) })
    await a.ready()
    await a.frame.click('[data-tab=map]'); await a.frame.click('[data-style=dark]')
    await a.frame.waitForSelector('.state .error', { timeout: 10000 })
    await a.page.unrouteAll()
    await a.frame.locator('.state button').click()
    await a.saved()
    assert.equal((await a.peek()).doc.style, 'dark')
  },
  async 'two windows: the older one cannot overwrite the newer'() {
    const a = await dev.open({ trip: 14 }), b = await dev.open({ trip: 14 })
    await a.ready(); await b.ready()
    await a.frame.click('[data-tab=map]'); await a.frame.click('[data-style=sepia]'); await a.saved()
    await b.frame.click('[data-tab=map]'); await b.frame.click('[data-style=atlas]')
    await b.frame.waitForSelector('.state .error', { timeout: 10000 })
    await b.frame.locator('.state button').click()
    await b.frame.waitForFunction(() => __poster()?.doc.style === 'sepia', null, { timeout: 10000 })
  },
  async 'the page without a trip lists the trips'() {
    const a = await dev.open({ trip: null })
    await a.frame.waitForSelector('.trips button')
    assert.equal(await a.frame.locator('.trips button').count(), 29)
    await a.frame.locator('.trips button', { hasText: 'Summer' }).click()
    await a.ready()
    await a.frame.getByRole('button', { name: 'Trips' }).click()
    await a.frame.waitForSelector('.trips button')
  },
  async 'on a phone the poster is shown, without the editing tools'() {
    const a = await dev.open({ trip: 15, size: { width: 390, height: 844 }, formFactor: 'phone' })
    await a.ready()
    assert.equal(await a.frame.locator('.grip').count(), 0)
    assert.equal(await a.frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await a.page.screenshot({ path: path.join(OUT, 'phone.png') })
  },
}
// Changes the user's own starting choice, so it runs after the others.
const LAST = {
  // Here because the other Immich test stops their shared stand-in server for a while.
  async 'Immich: each failure is explained, in French too'() {
    const answer = {}, a = await dev.open({ trip: 18, locale: 'fr', theme: 'dark', before: (p) => p.route('**/api/immich/**', (r) => (answer.body ? r.fulfill({ json: answer.body }) : r.continue())) }), f = a.frame
    await a.ready()
    for (const [code, text] of [['notSetUp', /pas encore connecté[\s\S]*asset\.view[\s\S]*Paramètres/], ['hostNotAllowed', /administrateur doit d’abord autoriser/], ['privateBlocked', /TREK_PLUGIN_ALLOW_PRIVATE_EGRESS=on/], ['noPermission', /manque une permission/]]) {
      answer.body = { ok: false, error: `immich.${code}` }
      await f.click('#immich')
      await f.waitForSelector('.im-message')
      assert.match(await f.locator('dialog').innerText(), text)
      if (code === 'notSetUp') await a.page.screenshot({ path: path.join(OUT, 'immich-setup-fr.png') })
      await a.page.keyboard.press('Escape')
      await f.waitForSelector('dialog', { state: 'detached' })
    }
    answer.body = null
    await f.click('#immich')
    await f.waitForSelector('.im-cell')
    await f.fill('#im-to', '2020-01-02'); await f.locator('#im-to').blur()
    await f.getByText('Aucune photo à ces dates.').waitFor()
    await f.getByRole('button', { name: 'Dates du voyage' }).click()
    await f.waitForSelector('.im-cell')
    assert.deepEqual(a.problems, [])
  },
  async 'default frame: every source, all photos at once, undo, reopening, export, next poster'() {
    const a = await dev.open({ trip: 19 }), f = a.frame, shapes = async () => (await a.peek()).doc.photos.map((p) => p.shape), frame = async () => (await a.peek()).doc.frame
    await a.ready()
    assert.deepEqual(await frame(), { shape: 'rect', size: 'M', outline: { color: '#ffffff', width: 4 } })
    await add(a, ['lisbon-tram'])
    // With the keyboard, and the focus stays on the choice.
    await f.locator('#frame-rect').focus()
    await a.page.keyboard.press('ArrowRight')
    assert.equal((await frame()).shape, 'square')
    assert.equal(await f.evaluate(() => document.activeElement.id), 'frame-square')
    assert.deepEqual(await shapes(), ['rect'], 'photos already there do not change')
    await add(a, ['ronda-town'])
    await f.locator('#frame-circle').check({ force: true })
    await f.getByRole('button', { name: /trip.s files/ }).click()
    await f.locator('.files input').first().check(); await f.getByRole('button', { name: 'Add 1' }).click()
    await f.waitForFunction(() => __poster().doc.photos.length === 3)
    await f.locator('#frame-rounded').check({ force: true })
    await f.locator('#frame-outline-10').check({ force: true })
    await f.locator('#frame-color').fill('#c02040')
    await f.locator('#frame-size-S').check({ force: true })
    await f.click('#immich'); await f.locator('.im-cell[title^="IMG_0004"]').click(); await f.click('#im-add')
    await f.waitForFunction(() => __poster().doc.photos.length === 4 && document.querySelector('#frame-all')?.disabled === false)
    let doc = (await a.peek()).doc
    assert.deepEqual(doc.photos.map((p) => [p.shape, Math.round(p.size), p.outline.color]), [['rect', 190, '#ffffff'], ['square', 190, '#ffffff'], ['circle', 190, '#ffffff'], ['rounded', 130, '#c02040']])
    const boxes = await Promise.all(doc.photos.map((_, i) => grip(a, i).boundingBox()))
    near(boxes[1].width, boxes[1].height, 1)
    boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => assert.ok(p.x + p.width <= q.x + 1 || q.x + q.width <= p.x + 1 || p.y + p.height <= q.y + 1 || q.y + q.height <= p.y + 1, 'photos overlap')))
    await a.page.screenshot({ path: path.join(OUT, 'frame.png') })

    // All at once, then one undo.
    await f.locator('#frame-square').check({ force: true })
    const was = (await a.peek()).doc
    await f.click('#frame-all')
    doc = (await a.peek()).doc
    assert.ok(doc.photos.every((p, i) => p.shape === 'square' && p.size === 130 && p.x === was.photos[i].x && p.y === was.photos[i].y))
    await a.page.keyboard.press('Control+z')
    assert.deepEqual((await a.peek()).doc, was)
    await a.page.keyboard.press('Control+y')
    // One photo keeps its own shape, square and back.
    await grip(a, 0).focus()
    await f.selectOption('select[name=shape]', 'polaroid')
    await f.selectOption('select[name=shape]', 'square')
    await f.selectOption('select[name=shape]', 'rect')
    await drawn(a)
    const one = await grip(a, 0).boundingBox()
    assert.ok(one.width > one.height * 1.3, 'the whole photo is back')
    doc = (await a.peek()).doc
    assert.deepEqual(doc.photos.map((p) => p.shape), ['rect', 'square', 'square', 'square'])
    await a.saved(); await a.page.close()
    assert.deepEqual(a.problems, [])

    const b = await dev.open({ trip: 19 }), g = b.frame
    await b.ready()
    assert.deepEqual((await b.peek()).doc, doc)
    const off = await exportAgainstEditor(b)
    console.log('     export against editor, mean difference per photo (0-255):', off.photos.map((x) => x.toFixed(1)).join(', '))
    assert.ok(off.photos.every((x) => x < 10))
    await b.page.close()

    // The next poster starts with the last choice; one made before keeps the usual frame.
    const c = await dev.open({ trip: 16, locale: 'fr', theme: 'dark' })
    await c.ready()
    assert.deepEqual((await c.peek()).doc.frame, { shape: 'square', size: 'S', outline: { color: '#c02040', width: 10 } })
    await c.page.screenshot({ path: path.join(OUT, 'frame-fr.png') })
    const old = await dev.open({ trip: 17 })
    await old.ready()
    if ((await old.peek()).doc.photos.length) assert.equal((await old.peek()).doc.frame.shape, 'rect')
    assert.deepEqual([...b.problems, ...c.problems], [])
  },
  // Last of all: it also clicks through the default frames, which the next posters of this user would take.
  async 'every choice in the panels: a real click never scrolls the editor out of sight'() {
    const a = await dev.open({ trip: 24, locale: 'fr', size: { width: 1300, height: 800 } }), f = a.frame
    await a.ready()
    await add(a, ['lisbon-tram'])
    const inSight = async (what) => {
      await drawn(a)
      const bar = await f.locator('.bar').boundingBox(), scrolled = await f.evaluate(() => [document.documentElement, document.body, document.getElementById('app'), document.querySelector('.editor'), document.querySelector('.side')].map((x) => x.scrollTop))
      assert.deepEqual([Math.round(bar.y), scrolled], [0, [0, 0, 0, 0, 0]], what)
    }
    for (const style of ['light', 'theme_autumn']) {
      await f.click('[data-tab=map]'); await f.click(`[data-style=${style}]`); await inSight(style)
      for (const tab of ['photos', 'shape', 'texts', 'page', 'route']) {
        await f.click(`[data-tab=${tab}]`)
        const n = await f.locator('.panel .seg label, .panel .frames label').count()
        for (let i = 0; i < n; i++) {
          const one = f.locator('.panel .seg label, .panel .frames label').nth(i)
          if (!await one.count()) break // the panel changed with the choice
          await one.click(); await inSight(`${style}, ${tab}, choice ${i + 1}`)
        }
      }
      await f.click('[data-tab=texts]')
      for (const name of ['En haut', 'Aucune', 'En bas']) {
        await f.locator('.seg').last().getByText(name, { exact: true }).click(); await inSight(name)
        assert.equal((await a.peek()).doc.band.pos, { 'En haut': 'top', Aucune: 'none', 'En bas': 'bottom' }[name])
      }
    }
    assert.deepEqual(a.problems, [])
  },
}
let failed = 0
const wanted = ([name]) => name.includes(process.argv[2] ?? '')
const queue = Object.entries(CASES).filter(wanted)
async function run([name, test]) {
  await test().then(() => console.log('ok  ', name), async (e) => { failed++; for (const [i, p] of dev.browser.contexts().flatMap((c) => c.pages()).entries()) await p.screenshot({ path: path.join(OUT, `failed-${i}.png`) }).catch(() => {}); console.log('FAIL', name, '\n', e.stack?.split('\n').slice(0, 12).join('\n')) })
}
try {
  // Four at a time, each on a trip of its own.
  await Promise.all([0, 1, 2, 3].map(async () => {
    for (let c; (c = queue.shift());) await run(c)
  }))
  for (const c of Object.entries(LAST).filter(wanted)) await run(c)
} finally { await dev.stop() }
process.exitCode = failed ? 1 : 0
