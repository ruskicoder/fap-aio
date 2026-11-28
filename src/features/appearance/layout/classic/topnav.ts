// Classic top navigation and centred column (appearance R6.2 to R6.4, R6.8, R6.9; APP-7.4). The old FAP
// structure on FAP v2: a shadow-rooted bar with the FPT logo, "Academic Portal" and the old menu groups goes
// into FAP's own top bar (`.navbar-custom .topbar`), before FAP's right-hand menu, so FAP's campus badge,
// user menu, language and notification controls stay FAP's own and keep working. The left sidebar and the top
// bar's logo and sidebar toggle are hidden by class, never removed. Page content sits in a centred column of
// 1140 px. Selectors come from the fixtures and pages.md; the live check is owed at UAT (gate G-SELECTORS).
//
// Raw fallbacks: without `.navbar-custom` the bar goes to the top of `.wrapper`; without sidebar links no bar
// is inserted and the sidebar stays, so the page never loses its navigation.
import { classicMenu, isCurrent, type MenuGroup } from './classic-menu'
import { HOST_ATTR, hide, insert, type Patch } from './patch'
import type { ClassicPart } from './controller'

export const TOPNAV_ID = 'classic-topnav'
export const CENTRED_MAX_PX = 1140
const FALLBACK_LOGO = '/assets/images/logo-fpt.png'

const CSS = `
:host { all: initial; display: flex; align-items: center; flex: 1 1 0; min-width: 0; align-self: stretch; font: 14px/1.4 var(--ct-body-font-family, system-ui, sans-serif); color: var(--ct-body-color, #212529); }
nav { display: flex; align-items: center; gap: 0.75rem; width: 100%; min-width: 0; padding: 0 0.5rem; box-sizing: border-box; }
.brand { display: inline-flex; align-items: center; gap: 0.5rem; flex: none; color: inherit; text-decoration: none; font-weight: 700; font-size: 15px; white-space: nowrap; padding: 4px 6px; border-radius: 6px; }
.brand img { width: 32px; height: 32px; }
.brand span { color: #c2410c; }
:host-context([data-bs-theme=dark]) .brand span { color: #fb923c; }
ul { list-style: none; margin: 0; padding: 0; }
.menu { display: flex; align-items: center; gap: 2px; flex: none; }
.menu[data-measure] { position: absolute; visibility: hidden; pointer-events: none; }
li { position: relative; }
.item { font: inherit; color: inherit; background: none; border: 0; border-radius: 6px; padding: 6px 10px; min-height: 32px; display: inline-flex; align-items: center; gap: 4px; cursor: pointer; text-decoration: none; white-space: nowrap; box-sizing: border-box; }
.item:hover, .item[aria-expanded=true] { background: var(--ct-tertiary-bg, #f1f3f5); }
.item.current { font-weight: 700; box-shadow: inset 0 -2px 0 #ea580c; }
.item svg { width: 16px; height: 16px; flex: none; }
.drop { position: absolute; top: calc(100% + 4px); left: 0; z-index: 1100; min-width: 14rem; max-width: min(24rem, 92vw); max-height: calc(100vh - 96px); overflow-y: auto; overscroll-behavior: contain; padding: 4px; box-sizing: border-box; background: var(--ct-dropdown-bg, var(--ct-secondary-bg, #fff)); border: 1px solid var(--ct-border-color, #dee2e6); border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14); }
.drop[hidden] { display: none; }
.drop a { display: block; padding: 6px 10px; border-radius: 6px; color: var(--ct-body-color, #212529); text-decoration: none; overflow-wrap: anywhere; }
.drop a:hover { background: var(--ct-tertiary-bg, #f1f3f5); }
.drop a[aria-current=page] { font-weight: 700; box-shadow: inset 3px 0 0 #ea580c; }
.all { width: min(40rem, 92vw); max-width: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr)); align-items: start; column-gap: 1rem; padding: 8px; }
.all section { margin-bottom: 0.5rem; }
.all h3 { margin: 4px 10px; font-size: 13px; font-weight: 700; color: #c2410c; }
:host-context([data-bs-theme=dark]) .all h3 { color: #fb923c; }
.compact { display: none; flex: none; }
nav[data-compact] .compact { display: block; }
a:focus-visible, button:focus-visible { outline: 2px solid #ea580c; outline-offset: 2px; }
`

const SVG = 'http://www.w3.org/2000/svg'
function chevron(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = doc.createElementNS(SVG, 'path')
  path.setAttribute('d', 'M6 9l6 6 6-6')
  path.setAttribute('fill', 'none')
  path.setAttribute('stroke', 'currentColor')
  path.setAttribute('stroke-width', '2')
  path.setAttribute('stroke-linecap', 'round')
  path.setAttribute('stroke-linejoin', 'round')
  svg.append(path)
  return svg
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, kids: (Node | string)[] = []) {
  const e = Object.assign(doc.createElement(tag), props)
  e.append(...kids)
  return e
}

function link(doc: Document, l: { label: string; href: string }, path: string): HTMLAnchorElement {
  const a = el(doc, 'a', { href: l.href, textContent: l.label })
  if (isCurrent(l.href, path)) a.setAttribute('aria-current', 'page')
  return a
}

/** A button that opens a list below it (APG disclosure navigation): Escape and a click outside close it. */
function disclosure(doc: Document, id: string, label: string, panel: HTMLElement, current: boolean): HTMLLIElement {
  const btn = el(doc, 'button', { type: 'button', className: current ? 'item current' : 'item' }, [label, chevron(doc)])
  btn.setAttribute('aria-expanded', 'false')
  btn.setAttribute('aria-controls', id)
  panel.id = id
  panel.hidden = true
  return el(doc, 'li', { className: 'group' }, [btn, panel])
}

/** Draws the bar into the host's shadow root; exported for tests. */
export function renderTopNav(doc: Document, host: HTMLElement, groups: readonly MenuGroup[], opts: { logo: string; path: string }): void {
  const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  root.replaceChildren()
  const brandImg = el(doc, 'img', { src: opts.logo, alt: '', width: 32, height: 32 })
  const brand = el(doc, 'a', { className: 'brand', href: '/' }, [brandImg, el(doc, 'span', { textContent: 'Academic Portal' })])
  const holds = (g: MenuGroup) => g.links.some((l) => isCurrent(l.href, opts.path))

  const menu = el(doc, 'ul', { className: 'menu' }, groups.map((g) => {
    if (g.id === 'home') {
      const a = link(doc, g.links[0]!, opts.path)
      a.className = isCurrent(a.getAttribute('href') ?? '', opts.path) ? 'item current' : 'item'
      a.textContent = g.links[0]!.label
      return el(doc, 'li', {}, [a])
    }
    const list = el(doc, 'ul', { className: 'drop' }, g.links.map((l) => el(doc, 'li', {}, [link(doc, l, opts.path)])))
    return disclosure(doc, `fap-aio-classic-menu-${g.id}`, g.title, list, holds(g))
  }))
  menu.setAttribute('aria-label', 'FAP pages')

  // One "Menu" button with every group when the row does not fit (a docked panel or a narrow window).
  const all = el(doc, 'div', { className: 'drop all' }, groups.map((g) => el(doc, 'section', {}, [
    el(doc, 'h3', { textContent: g.title }),
    el(doc, 'ul', {}, g.links.map((l) => el(doc, 'li', {}, [link(doc, l, opts.path)]))),
  ])))
  const compactLi = disclosure(doc, 'fap-aio-classic-menu-all', 'Menu', all, false)
  const compact = el(doc, 'ul', { className: 'compact' }, [compactLi])
  compact.setAttribute('aria-label', 'FAP pages')

  const nav = el(doc, 'nav', {}, [brand, menu, compact])
  nav.setAttribute('aria-label', 'Classic FAP menu')
  root.append(el(doc, 'style', { textContent: CSS }), nav)

  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('button[aria-controls]')]
  const close = (b: HTMLButtonElement) => {
    b.setAttribute('aria-expanded', 'false')
    const p = root.getElementById(b.getAttribute('aria-controls') ?? '')
    if (p) p.hidden = true
  }
  const closeAll = (except?: HTMLButtonElement) => { for (const b of buttons()) if (b !== except) close(b) }
  const view = doc.defaultView
  const open = (b: HTMLButtonElement, panel: HTMLElement) => {
    closeAll(b)
    b.setAttribute('aria-expanded', 'true')
    panel.hidden = false
    // A long list scrolls inside itself and ends above the window's bottom edge (set through CSSOM, which FAP's CSP allows).
    const below = (view?.innerHeight ?? 0) - b.getBoundingClientRect().bottom - 16
    if (below > 0) panel.style.setProperty('max-height', `${Math.max(160, Math.round(below))}px`)
  }
  for (const b of buttons()) {
    const panel = root.getElementById(b.getAttribute('aria-controls') ?? '')!
    b.addEventListener('click', () => {
      if (b.getAttribute('aria-expanded') === 'true') close(b)
      else open(b, panel)
    })
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown') return
      e.preventDefault()
      open(b, panel)
      panel.querySelector<HTMLAnchorElement>('a')?.focus()
    })
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(b); b.focus(); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const links = [...panel.querySelectorAll<HTMLAnchorElement>('a')]
      const at = links.indexOf(root.activeElement as HTMLAnchorElement)
      links[(at + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length]?.focus()
    })
  }
  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    const open = buttons().find((b) => b.getAttribute('aria-expanded') === 'true')
    if (open) { close(open); open.focus() }
  })
  // A click or focus outside the bar closes any open list. The listeners go when the host leaves the page.
  const outside = (e: Event) => {
    if (!host.isConnected) { doc.removeEventListener('click', outside, true); doc.removeEventListener('focusin', outside, true); return }
    if (!e.composedPath().includes(host)) closeAll()
  }
  doc.addEventListener('click', outside, true)
  doc.addEventListener('focusin', outside, true)

  // Full row when it fits, else the Menu button; measured, so FAP's fonts and the docked width are taken into account.
  const fit = () => {
    if (!host.isConnected) { observer?.disconnect(); return }
    const width = host.getBoundingClientRect().width
    const need = brand.getBoundingClientRect().width + menu.scrollWidth + 32
    const tight = width > 0 && need > width
    if (tight === nav.hasAttribute('data-compact')) return
    closeAll()
    nav.toggleAttribute('data-compact', tight)
    menu.toggleAttribute('data-measure', tight)
    if (tight) menu.setAttribute('aria-hidden', 'true')
    else menu.removeAttribute('aria-hidden')
  }
  const observer = view && 'ResizeObserver' in view ? new view.ResizeObserver(() => fit()) : null
  observer?.observe(host)
  // The host is not on the page yet while the insert patch builds it; the observer measures once it is.
  if (host.isConnected) fit()
}

const navbar = (doc: Document) => doc.querySelector('.navbar-custom')
const ourBar = (doc: Document) => doc.querySelector(`[${HOST_ATTR}="${TOPNAV_ID}"]`)

/** Where the bar goes: FAP's top bar before its right-hand menu, else the top of `.wrapper`. */
function barParent(doc: Document): Element | null {
  if (!classicMenu(doc).length) return null
  const bar = navbar(doc)
  return bar?.querySelector('.topbar') ?? bar ?? doc.querySelector('.wrapper')
}
function barBefore(doc: Document): Element | null {
  const p = barParent(doc)
  if (!p) return null
  return p.querySelector(':scope > .topbar-menu') ?? (p.matches('.wrapper') ? p.firstElementChild : null)
}

export function topNavPatches(doc: Document): Patch[] {
  // Hidden only once our bar is on the page, so a failed insert never leaves the page without navigation.
  const whileBar = (sel: string) => () => (ourBar(doc)?.isConnected ? doc.querySelector(sel) : null)
  return [
    insert(TOPNAV_ID, () => barParent(doc), (d) => {
      const host = d.createElement('div')
      const logo = d.querySelector('.navbar-custom .logo-topbar .logo-sm img, .leftside-menu .logo-sm img')?.getAttribute('src') || FALLBACK_LOGO
      renderTopNav(d, host, classicMenu(d), { logo, path: d.location?.pathname ?? '/' })
      return host
    }, () => barBefore(doc)),
    hide('classic-sidebar', whileBar('.leftside-menu')),
    // FAP's logo and sidebar toggle: our bar carries the logo, and the sidebar is hidden.
    hide('classic-topbar-brand', whileBar('.navbar-custom .fap-topbar__brand')),
  ]
}

const C = 'html.fap-aio-classic'
export const topNavPart: ClassicPart = {
  id: 'top-navigation',
  css: [
    // No sidebar, so no sidebar offset for the content, the top bar and the footer (R6.4).
    `${C} .content-page { margin-left: 0 !important; }`,
    `${C} .navbar-custom { left: 0 !important; margin-left: 0 !important; }`,
    `${C} .footer { left: 0 !important; }`,
    // Centred fixed-width column; Wide FAP pages still wins when it is on (R7.4).
    `${C}:not(.fap-aio-wide) .content-page .container-fluid { max-width: ${CENTRED_MAX_PX}px; margin-left: auto; margin-right: auto; }`,
    // Our bar takes the room between the hidden brand and FAP's right-hand menu.
    `${C} .navbar-custom .topbar { display: flex; align-items: center; }`,
    `[${HOST_ATTR}="${TOPNAV_ID}"] { display: flex; flex: 1 1 0; min-width: 0; align-self: stretch; }`,
  ].join('\n'),
  patches: topNavPatches,
}
