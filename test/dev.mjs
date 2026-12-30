// Starts the SDK preview and the fake Dawarich and Immich servers, and opens the editor the way TREK shows it.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright-core'
import { FAKE_DAWARICH, FAKE_IMMICH, dawarichTracks, fixtures } from '../scripts/samples.mjs'
import { fakeImmich } from './fake-immich.mjs'

export const ROOT = path.join(import.meta.dirname, '..')

export async function start(port, copies = 0) {
  fs.writeFileSync(path.join(ROOT, 'dev-fixtures.json'), JSON.stringify(fixtures(copies)))
  fs.rmSync(path.join(ROOT, '.trek-dev'), { recursive: true, force: true })
  const seen = []
  const fake = http.createServer((q, r) => {
    seen.push({ url: q.url, auth: q.headers.authorization })
    r.writeHead(q.headers.authorization === 'Bearer made-up-key' ? 200 : 401, { 'content-type': 'application/json', 'x-total-pages': '1' })
    r.end(JSON.stringify(q.url.startsWith('/api/v1/tracks') ? dawarichTracks() : []))
  }).listen(FAKE_DAWARICH)
  const immich = fakeImmich()
  const library = immich.listen(FAKE_IMMICH)
  const dev = spawn(process.execPath, [path.join(ROOT, 'node_modules/trek-plugin-sdk/dist/cli/trek-plugin.js'), 'dev', ROOT, '--port', String(port)], { stdio: 'pipe', env: { ...process.env, TREK_PLUGIN_ALLOW_PRIVATE_EGRESS: 'on' } })
  let log = ''
  dev.stdout.on('data', (d) => { log += d }); dev.stderr.on('data', (d) => { log += d })
  for (let i = 0; !(await fetch(`http://localhost:${port}/`).then((r) => r.ok, () => false)); i++) {
    if (i > 80) throw new Error('dev server did not start\n' + log)
    await new Promise((r) => setTimeout(r, 250))
  }
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome' })

  async function open({ trip = 1, locale = 'en', theme = 'light', size = { width: 1440, height: 900 }, formFactor = 'desktop', scale = 1, offline = false, before } = {}) {
    const page = await browser.newPage({ viewport: size, deviceScaleFactor: scale, timezoneId: 'Europe/Paris', colorScheme: theme })
    page.setDefaultTimeout(8000)
    const problems = []
    page.on('console', (m) => { if (m.type() === 'error' && !/__dev\/version|net::ERR_FAILED|404/.test(m.text() + m.location().url)) problems.push(m.text()) })
    page.on('pageerror', (e) => problems.push(String(e)))
    if (offline) await page.route('https://tiles.openfreemap.org/**', (r) => r.abort())
    await before?.(page)
    await page.goto(`http://localhost:${port}/preview?chrome=0&theme=${theme}`)
    await page.evaluate(({ trip, locale, theme, formFactor }) => {
      const base = window.ctx
      window.ctx = () => { const c = base(); return { ...c, tripId: trip && String(trip), locale, formats: { ...c.formats, locale }, viewport: { surface: 'trip-tab', formFactor, fill: true, insets: { top: 0, bottom: 0 } } } }
      const css = document.createElement('style')
      css.textContent = '#f{width:100vw!important;height:100vh!important;position:fixed!important;inset:0;max-width:none!important;border:0!important}'
      document.head.append(css)
      window.postCtx()
    }, { trip, locale, theme, formFactor })
    const frame = page.frames().find((f) => f.url().includes('/ui/'))
    if (trip) await frame.waitForFunction(() => globalThis.__poster?.(), null, { timeout: 15000 })
    return { page, frame, problems, peek: () => frame.evaluate(() => JSON.parse(JSON.stringify(globalThis.__poster()))), ready: () => frame.waitForFunction(() => document.getElementById('app').dataset.map === 'ok' && document.getElementById('app').dataset.photos === 'ready', null, { timeout: 45000 }), saved: () => frame.waitForFunction(() => globalThis.__poster().state === 'saved', null, { timeout: 10000 }) }
  }
  return { browser, open, seen, immich, log: () => log, stop: async () => { await browser.close(); dev.kill(); for (const s of [fake, library]) { s.closeAllConnections(); s.close() } } }
}
export const sample = (name) => path.join(ROOT, 'test/samples', `${name}.jpg`)
