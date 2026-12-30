// The window that picks photos in the user's Immich. It only ever talks to the plugin's own routes.
import { ApiError, call } from './api.js'
import { MAX_PHOTOS } from './doc.js'
import { button, errorText, h } from './dom.js'
import { longDay, t } from './i18n.js'

const BATCH = 24 // thumbnails in a request
const thumbs = new Map() // photo id -> data address; kept while the page is open
const KEEP = 3000

/** `used`: ids already on the poster. `room`: photos it can still take. `onadd` receives the chosen ones. */
export function immichDialog({ trip, used, room, onadd }) {
  const dates = { from: trip.start ?? '', to: trip.end ?? trip.start ?? '' }
  let from = dates.from, to = dates.to, album = '', favorite = false
  let photos = [], cells = [], others = 0, next = null, loading = false, turn = 0, last = -1, closed = false
  const chosen = new Map()
  const byId = new Map()

  // -- thumbnails: only those in sight are asked for, a few requests at a time

  const wanted = new Set()
  let running = 0
  const show = (cell, src) => {
    if (src) cell.replaceChildren(h('img', { src, alt: '', decoding: 'async', draggable: false }))
    else cell.replaceChildren(h('span.none', {}, t('immich.noThumb')))
    cell.dataset.thumb = src ? 'ok' : 'none'
  }
  async function pump() {
    while (running < 3 && wanted.size && !closed) {
      const ids = [...wanted].slice(0, BATCH)
      ids.forEach((id) => wanted.delete(id))
      running++
      call(`/immich/thumbs?ids=${ids.join(',')}`).then(({ thumbs: got }) => {
        if (thumbs.size > KEEP) thumbs.clear()
        for (const id of ids) {
          if (got[id]) thumbs.set(id, got[id])
          const cell = byId.get(id)
          if (cell) { seen.unobserve(cell); show(cell, got[id]) }
        }
      }, () => ids.forEach((id) => { const cell = byId.get(id); if (cell) { seen.unobserve(cell); show(cell, null) } }))
        .finally(() => { running--; pump() })
    }
  }
  let pumpTimer
  const body = h('.im-body.trek-scroll')
  const seen = new IntersectionObserver((list) => {
    for (const { target, isIntersecting } of list) {
      const id = target.dataset.id
      if (!isIntersecting) { wanted.delete(id); continue }
      if (thumbs.has(id)) { seen.unobserve(target); show(target, thumbs.get(id)) } else wanted.add(id)
    }
    clearTimeout(pumpTimer); pumpTimer = setTimeout(pump, 60) // a fast scroll skips what it passes
  }, { root: body, rootMargin: '300px 0px' })
  const end = h('.im-end')
  const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) more() }, { root: body, rootMargin: '1200px 0px' })

  // -- the list

  const grid = h('div', { role: 'group', 'aria-label': t('immich.grid'), onkeydown: keys })
  const line = h('p.note', { role: 'status' })

  function restart() {
    turn++; photos = []; cells = []; byId.clear(); wanted.clear(); seen.disconnect(); near.disconnect()
    others = 0; next = 1; loading = false; last = -1
    grid.replaceChildren(); end.replaceChildren(); body.replaceChildren(grid, end); body.scrollTop = 0
    line.textContent = ''
    more()
  }
  async function more() {
    if (loading || !next || closed) return
    const mine = turn
    loading = true
    near.disconnect()
    end.replaceChildren(h('p.note.wait', { role: 'status' }, t('loading')))
    try {
      const q = new URLSearchParams({ page: next })
      if (from) q.set('from', from)
      if (to) q.set('to', to)
      if (album) q.set('album', album)
      if (favorite) q.set('favorite', '1')
      const got = await call(`/immich/search?${q}`)
      if (mine !== turn || closed) return
      next = got.next
      others += got.others
      append(got.photos)
      end.replaceChildren()
      line.textContent = others ? t('immich.others', { n: others }) : ''
      if (!photos.length && !next) empty()
      loading = false
      if (next) near.observe(end) // tells at once when the end is still in sight
    } catch (e) {
      if (mine !== turn || closed) return
      loading = false
      if (!(e instanceof ApiError)) console.error(e)
      failed(e)
    }
  }
  function append(list) {
    for (const p of list) {
      const i = photos.push(p) - 1, date = p.taken?.slice(0, 10) ?? ''
      let group = grid.lastElementChild
      if (group?.dataset.day !== date) {
        const head = h('h3', {}, date ? longDay(date) : t('immich.undated'))
        grid.append(group = h('section', { 'data-day': date }, head, h('.im-grid')))
      }
      const label = [p.name, p.taken?.slice(11, 16), p.favorite && t('immich.favourite'), used.has(p.id) && t('immich.onPoster')].filter(Boolean).join(', ')
      const cell = h('button.im-cell', { type: 'button', title: label, 'aria-label': label, 'aria-pressed': String(chosen.has(p.id)), 'data-id': p.id, 'data-used': used.has(p.id) ? t('immich.onPoster') : null, tabIndex: i ? -1 : 0, onclick: (e) => pick(i, e.shiftKey), onfocus: () => rove(i) })
      cells.push(cell); byId.set(p.id, cell)
      group.lastElementChild.append(cell)
      seen.observe(cell)
    }
  }
  function empty() {
    const plain = album || favorite || (!from && !to)
    end.replaceChildren(h('.im-message', {}, h('p', { role: 'status' }, t(plain ? 'immich.noneAlbum' : 'immich.none')), h('p.note', {}, t(plain ? 'immich.noneAlbumHint' : 'immich.noneHint'))))
  }
  function failed(e) {
    const setup = ['immich.notSetUp', 'immich.hostNotAllowed'].includes(e.code)
    end.replaceChildren(h('.im-message', {}, h('p', { role: 'alert', class: e.code === 'immich.notSetUp' ? '' : 'error' }, errorText(e)),
      setup && [h('h3', {}, t('immich.setup')), h('ol', {}, ['setup1', 'setup2', 'setup3'].map((k) => h('li', {}, t(`immich.${k}`))))],
      button(t('retry'), () => { if (photos.length) more(); else { restart(); albums() } })))
  }

  // -- choosing

  function set(i, on) {
    const p = photos[i]
    if (on) chosen.set(p.id, p); else chosen.delete(p.id)
    cells[i].setAttribute('aria-pressed', String(on))
  }
  function pick(i, range) {
    const on = !chosen.has(photos[i].id)
    if (range && last >= 0) for (let k = Math.min(i, last); k <= Math.max(i, last); k++) set(k, true)
    else set(i, on)
    last = i
    count()
  }
  function rove(i) { for (const c of grid.querySelectorAll('[tabindex="0"]')) c.tabIndex = -1; cells[i].tabIndex = 0 }
  function keys(e) {
    const i = cells.indexOf(e.target)
    if (i < 0 || e.ctrlKey || e.metaKey || e.altKey) return
    let to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: cells.length - 1 }[e.key]
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      // The cell of the next row that is closest sideways, across the days.
      const step = e.key === 'ArrowDown' ? 1 : -1, here = cells[i].getBoundingClientRect()
      let row = null, best = Infinity
      for (let k = i + step; cells[k]; k += step) {
        const r = cells[k].getBoundingClientRect()
        if (Math.abs(r.top - here.top) < 2) continue
        row ??= r.top
        if (Math.abs(r.top - row) > 2) break
        if (Math.abs(r.left - here.left) < best) { best = Math.abs(r.left - here.left); to = k }
      }
    }
    if (to == null) return
    e.preventDefault()
    cells[to]?.focus()
  }
  function count() {
    const n = chosen.size, over = n > room
    total.textContent = over ? t('tooMany', { n: MAX_PHOTOS }) : n ? t('immich.selected', { n }) : ''
    total.className = over ? 'error' : 'note'
    add.textContent = t('add', { n })
    add.disabled = !n || over
  }

  // -- controls

  const date = (name, value, onvalue) => h('input.trek-input', { type: 'date', id: `im-${name}`, value, onchange: (e) => { onvalue(e.target.value); sync(); restart() } })
  const fromBox = date('from', from, (v) => { from = v; if (to && from > to) to = from })
  const toBox = date('to', to, (v) => { to = v; if (to && from > to) from = to })
  const back = button(t('immich.tripDates'), () => { ({ from, to } = dates); sync(); restart() }, 'ghost', { id: 'im-dates' })
  const albumBox = h('select.trek-select', { id: 'im-album', 'data-trek-native': '', onchange: (e) => {
    const was = album
    album = e.target.value
    // An album is shown whole; going back to all photos goes back to the trip.
    if (album && !was) from = to = ''
    if (!album) ({ from, to } = dates)
    sync(); restart()
  } })
  const albumField = h('.im-field', { hidden: true }, h('label', { htmlFor: 'im-album' }, t('immich.album')), albumBox)
  const albumNote = h('p.note', { hidden: true }, t('immich.noAlbums'))
  function sync() {
    fromBox.value = from; toBox.value = to
    back.hidden = !dates.from || (from === dates.from && to === dates.to)
  }
  async function albums() {
    let list = []
    try { ({ albums: list } = await call('/immich/albums')) } catch (e) { albumNote.hidden = e.code !== 'immich.noPermission' }
    if (closed || !list.length) return
    albumNote.hidden = true
    albumBox.replaceChildren(h('option', { value: '' }, t('immich.allPhotos')), ...list.map((a) => h('option', { value: a.id }, t('immich.albumCount', { name: a.name || t('untitled'), n: a.count }))))
    albumBox.value = album
    albumField.hidden = false
  }

  const total = h('span.note', { role: 'status', id: 'im-count' })
  const add = button('', () => {
    // In the order they were taken, whatever the order of the clicks.
    const list = [...chosen.values()].sort((a, b) => String(a.taken).localeCompare(String(b.taken)))
    dlg.close()
    onadd(list)
  }, 'primary', { id: 'im-add' })
  const dlg = h('dialog.im', { 'aria-labelledby': 'im-title', onclose: () => { closed = true; seen.disconnect(); near.disconnect(); clearTimeout(pumpTimer); dlg.remove() } },
    h('h2', { id: 'im-title' }, t('immich.title')),
    h('.im-controls', {},
      h('.im-field', {}, h('label', { htmlFor: 'im-from' }, t('immich.from')), fromBox),
      h('.im-field', {}, h('label', { htmlFor: 'im-to' }, t('immich.to')), toBox),
      albumField,
      h('label.check', {}, h('input', { type: 'checkbox', id: 'im-favourites', onchange: (e) => { favorite = e.target.checked; restart() } }), t('immich.favourites')),
      back),
    albumNote, body,
    h('.im-foot', {}, h('div', {}, total, line), button(t('cancel'), () => dlg.close(), 'ghost'), add))
  document.body.append(dlg)
  dlg.showModal()
  sync(); count(); restart(); albums()
}
