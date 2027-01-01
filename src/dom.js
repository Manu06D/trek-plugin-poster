// Small helpers to build the page.
import { t } from './i18n.js'

export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.')
  const el = document.createElement(name || 'div')
  if (classes.length) el.className = classes.join(' ')
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else if (k in el && !k.startsWith('aria') && k !== 'list') el[k] = v
    else el.setAttribute(k, v === true ? '' : v)
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false))
  return el
}
const ICONS = {
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11', redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13', back: 'm12 19-7-7 7-7M19 12H5', plus: 'M5 12h14M12 5v14', minus: 'M5 12h14',
  rename: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4', remove: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', up: 'm5 12 7-7 7 7M12 19V5', down: 'm19 12-7 7-7-7M12 5v14',
  fit: 'M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3',
}
/** One of the icons above, or the path of another on the same grid. */
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true')
  s.innerHTML = `<path d="${ICONS[name] ?? name}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
  return s
}
export const iconButton = (name, label, onclick, more) => h('button.icon', { type: 'button', title: label, 'aria-label': label, onclick, ...more }, icon(name))
export const button = (label, onclick, kind = 'secondary', more) => h(`button.trek-btn.trek-btn--${kind}`, { type: 'button', onclick, ...more }, label)
export const errorText = (e) => { const key = `errors.${e?.code ?? 'failed'}`, s = t(key); return s === key ? t('errors.failed') : s }
