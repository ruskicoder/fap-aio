// @vitest-environment happy-dom
// APP-7.4: Classic top navigation and centred column (appearance R6.2 to R6.4, R6.8, R6.9).
import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { installFakeChrome } from './helpers/fake-chrome'
import { CLASSIC_MENU, classicMenu, isCurrent, sidebarLabels } from '../src/features/appearance/layout/classic/classic-menu'
import { CENTRED_MAX_PX, TOPNAV_ID, renderTopNav, topNavPart, topNavPatches } from '../src/features/appearance/layout/classic/topnav'
import { HIDDEN_CLASS, HOST_ATTR, PatchLog } from '../src/features/appearance/layout/classic/patch'
import { CLASSIC_CLASS, CLASSIC_KEY, clearClassicParts, registerClassicPart, startClassic } from '../src/features/appearance/layout/classic/controller'
import { StylePipeline } from '../src/features/appearance/pipeline'
import { write } from '../src/shared/storage/catalog'

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))
// Scripts, stylesheets and images would make happy-dom try to load them.
const strip = (h: string) => h.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<link\b[^>]*>/gi, '').replace(/<img\b[^>]*>/gi, '')
const fixture = (n: string, lang = 'en') => new DOMParser().parseFromString(strip(readFileSync(`test/fixtures/${lang}/${n}`, 'utf8')), 'text/html')
const bar = (d: Document) => d.querySelector<HTMLElement>(`[${HOST_ATTR}="${TOPNAV_ID}"]`)

describe('menu model', () => {
  it('keeps the old groups in order, drops Coursera without a v2 route, and takes labels from FAP', () => {
    const menu = classicMenu(fixture('home.html'))
    expect(menu.map((g) => g.title)).toEqual(['Home', 'News', 'Procedures and applications', 'Lookup', 'Reports', 'Information'])
    expect(CLASSIC_MENU.map((g) => g.title)).toEqual(['Home', 'News', 'Procedures and applications', 'Lookup', 'Reports', 'Coursera', 'Information'])
    expect(menu[0]!.links).toEqual([{ label: 'Home', href: '/' }])
    expect(menu.find((g) => g.id === 'reports')!.links.slice(0, 3)).toEqual([
      { label: 'Attendance report', href: '/Report/Attendance' }, { label: 'Grade report', href: '/Report/Grade' }, { label: 'Academic transcript', href: '/Report/Transcript' },
    ])
    // Every sidebar link of the fixture has a place, once.
    const hrefs = menu.flatMap((g) => g.links.map((l) => l.href)).filter((h) => h !== '/')
    expect(new Set(hrefs).size).toBe(hrefs.length)
    expect(new Set(hrefs)).toEqual(new Set(sidebarLabels(fixture('home.html')).keys()))
  })

  it('keeps FAP\'s language (R6.9)', () => {
    const menu = classicMenu(fixture('grade.html', 'vi'))
    expect(menu.find((g) => g.id === 'reports')!.links.map((l) => l.label)).toContain('Bảng điểm')
  })

  it('drops routes FAP does not show and keeps unknown FAP links under Information', () => {
    const d = fixture('home.html')
    for (const a of d.querySelectorAll('.side-nav a[href="/News"]')) a.remove()
    const extra = d.createElement('a')
    extra.className = 'side-nav-link'
    extra.setAttribute('href', '/Survey')
    extra.textContent = ' Student survey '
    d.querySelector('.side-nav')!.append(extra)
    const menu = classicMenu(d)
    expect(menu.flatMap((g) => g.links.map((l) => l.href))).not.toContain('/News')
    expect(menu.find((g) => g.id === 'information')!.links.at(-1)).toEqual({ label: 'Student survey', href: '/Survey' })
    d.querySelector('.side-nav')!.replaceChildren()
    expect(classicMenu(d)).toEqual([])
  })

  it('matches the current page by path', () => {
    expect(isCurrent('/Report/Grade', '/Report/Grade/')).toBe(true)
    expect(isCurrent('/Report/Grade', '/report/grade')).toBe(true)
    expect(isCurrent('/', '/Home')).toBe(true)
    expect(isCurrent('/Report', '/Report/Grade')).toBe(false)
  })
})

describe('top navigation patches', () => {
  for (const name of ['home.html', 'grade.html', 'timetable.html', 'transcript.html']) {
    it(`put the bar in FAP's top bar and hide the sidebar on ${name}, then revert byte for byte`, () => {
      const d = fixture(name)
      const before = d.documentElement.outerHTML
      const log = new PatchLog()
      const r = log.apply(topNavPatches(d))
      expect(r.missing).toEqual([])
      const host = bar(d)!
      expect(host.parentElement!.matches('.navbar-custom .topbar')).toBe(true)
      expect(host.nextElementSibling!.matches('.topbar-menu')).toBe(true)
      expect(d.querySelector('.leftside-menu')!.classList.contains(HIDDEN_CLASS)).toBe(true)
      expect(d.querySelector('.fap-topbar__brand')!.classList.contains(HIDDEN_CLASS)).toBe(true)
      // FAP's campus badge and user menu stay FAP's own, next to the bar.
      expect(d.querySelector('.topbar-menu .jidox-campus-topbar')!.classList.contains(HIDDEN_CLASS)).toBe(false)
      expect(d.querySelector('.topbar-menu .fap-topbar-user')).toBeTruthy()
      const text = host.shadowRoot!.textContent ?? ''
      for (const t of ['Academic Portal', 'Home', 'News', 'Procedures and applications', 'Lookup', 'Reports', 'Information']) expect(text).toContain(t)
      expect(text).not.toContain('Coursera')
      log.revertAll()
      expect(d.documentElement.outerHTML).toBe(before)
    })
  }

  it('leave the sidebar alone when FAP shows no sidebar links (raw fallback)', () => {
    const d = fixture('home.html')
    d.querySelector('.side-nav')!.replaceChildren()
    const before = d.documentElement.outerHTML
    const r = new PatchLog().apply(topNavPatches(d))
    expect(r.missing).toEqual([TOPNAV_ID, 'classic-sidebar', 'classic-topbar-brand'])
    expect(d.documentElement.outerHTML).toBe(before)
  })

  it('go to the top of .wrapper when FAP has no top bar', () => {
    const d = fixture('home.html')
    d.querySelector('.navbar-custom')!.remove()
    const r = new PatchLog().apply(topNavPatches(d))
    expect(r.missing).toEqual(['classic-topbar-brand'])
    expect(d.querySelector('.wrapper')!.firstElementChild).toBe(bar(d))
    expect(d.querySelector('.leftside-menu')!.classList.contains(HIDDEN_CLASS)).toBe(true)
  })

  it('centre the content in a fixed column unless Wide FAP pages is on, and clear the sidebar offset', () => {
    expect(topNavPart.css).toContain(`html.fap-aio-classic:not(.fap-aio-wide) .content-page .container-fluid { max-width: ${CENTRED_MAX_PX}px; margin-left: auto; margin-right: auto; }`)
    expect(topNavPart.css).toContain('html.fap-aio-classic .content-page { margin-left: 0 !important; }')
    expect(topNavPart.css).toContain('html.fap-aio-classic .navbar-custom { left: 0 !important; margin-left: 0 !important; }')
  })
})

describe('the bar', () => {
  beforeEach(() => { document.body.innerHTML = '' })
  const mount = (path = '/Report/Grade') => {
    const host = document.createElement('div')
    document.body.append(host)
    renderTopNav(document, host, classicMenu(fixture('home.html')), { logo: '/assets/images/logo-fpt.png', path })
    const root = host.shadowRoot!
    const btn = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!
    const panel = (b: HTMLButtonElement) => root.getElementById(b.getAttribute('aria-controls')!)!
    return { host, root, btn, panel }
  }

  it('opens one list at a time on click and marks the current page', () => {
    const { root, btn, panel } = mount()
    const reports = btn('Reports')
    const news = btn('News')
    expect(reports.getAttribute('aria-expanded')).toBe('false')
    expect(panel(reports).hidden).toBe(true)
    reports.click()
    expect(reports.getAttribute('aria-expanded')).toBe('true')
    expect(panel(reports).hidden).toBe(false)
    news.click()
    expect(reports.getAttribute('aria-expanded')).toBe('false')
    expect(panel(news).hidden).toBe(false)
    news.click()
    expect(panel(news).hidden).toBe(true)
    // The current page: the group carries the bold underline, its link aria-current.
    expect(reports.classList.contains('current')).toBe(true)
    expect(panel(reports).querySelector('a[aria-current="page"]')!.getAttribute('href')).toBe('/Report/Grade')
    expect(root.querySelector('a.brand')!.getAttribute('href')).toBe('/')
    expect(root.querySelector('a.brand img')!.getAttribute('src')).toBe('/assets/images/logo-fpt.png')
  })

  it('closes on Escape with focus back on the button, and on a click outside', () => {
    const { root, btn, panel } = mount()
    const lookup = btn('Lookup')
    lookup.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(panel(lookup).hidden).toBe(false)
    expect(root.activeElement?.getAttribute('href')).toBe('/WeeklyTimetable')
    panel(lookup).querySelector('a')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(panel(lookup).hidden).toBe(true)
    expect(root.activeElement).toBe(lookup)
    lookup.click()
    expect(panel(lookup).hidden).toBe(false)
    document.body.click()
    expect(panel(lookup).hidden).toBe(true)
    expect(lookup.getAttribute('aria-expanded')).toBe('false')
  })

  it('offers every group under one Menu button for narrow widths', () => {
    const { root, btn, panel } = mount('/')
    const all = panel(btn('Menu'))
    expect([...all.querySelectorAll('h3')].map((h) => h.textContent)).toEqual(['Home', 'News', 'Procedures and applications', 'Lookup', 'Reports', 'Information'])
    expect(all.querySelectorAll('a').length).toBe(root.querySelectorAll('.menu a').length)
    expect(root.querySelector('.menu a.item')!.getAttribute('aria-current')).toBe('page')
  })
})

describe('the Classic switch with the top navigation', () => {
  beforeEach(() => {
    installFakeChrome()
    clearClassicParts()
    document.adoptedStyleSheets = []
    document.documentElement.className = ''
    document.body.innerHTML = fixture('grade.html').body.innerHTML
  })

  it('turns the bar and the centred column on and off without reload, restoring the page', async () => {
    registerClassicPart(topNavPart)
    const before = document.body.innerHTML
    const p = new StylePipeline(document)
    const c = startClassic(p, document)
    await c.ready
    await write('settings', { [CLASSIC_KEY]: true })
    await tick()
    expect(c.missing).toEqual([])
    expect(document.documentElement.classList.contains(CLASSIC_CLASS)).toBe(true)
    expect(p.get('classic')).toContain(`max-width: ${CENTRED_MAX_PX}px`)
    expect(bar(document)).toBeTruthy()
    expect(document.querySelector('.leftside-menu')!.classList.contains(HIDDEN_CLASS)).toBe(true)
    await write('settings', { [CLASSIC_KEY]: false })
    await tick()
    expect(bar(document)).toBeNull()
    expect(document.body.innerHTML).toBe(before)
    expect(p.get('classic')).toBeNull()
  })
})
