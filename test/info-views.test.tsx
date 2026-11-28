// @vitest-environment happy-dom
// INF-5.1: Info, Lecturers and Info, News views, watch keywords, and the info Today providers (info R3.3 to
// R3.7, R7.1 to R7.3, R7.9, R7.10, R1.2, R1.3; panel-ux R3.1).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import axe from 'axe-core'
import { installFakeChrome } from './helpers/fake-chrome'

vi.mock('../src/content/fap/queue', () => ({
  queuedGet: vi.fn(async () => ({ ok: false, error: { kind: 'network', message: 'offline' } })),
  queuedGetJson: vi.fn(async () => ({ ok: false, error: { kind: 'network', message: 'offline' } })),
  queue: { current: { pending: 0, waiting: null, stopped: false }, subscribe: () => () => {} },
  BUDGET_BUSY: 'request budget busy',
}))
const { LecturersView } = await import('../src/features/info/views/LecturersView')
const { NewsView, daysLeftText } = await import('../src/features/info/views/NewsView')
const { WatchKeywords, setWatchKeywords } = await import('../src/features/info/settings')
const { registerInfoSources } = await import('../src/features/info/sources')
const { registerInfoToday, attendanceItems, newsItems, courseraItems } = await import('../src/features/info/today')
const { todayProviders, clearTodayProviders, TODAY_ORDER } = await import('../src/content/panel/today/providers')
const { newsFeed } = await import('../src/features/info/news-feed')
const { attendanceRisk } = await import('../src/features/info/analyze')
const { groupsOf } = await import('../src/features/info/news-groups')
const { read, write } = await import('../src/shared/storage/catalog')

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const wait = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0)) })
const rules = JSON.parse(readFileSync('data/news/news-rules.json', 'utf8'))
const NOW = Date.now()
const iso = (days: number) => new Date(NOW + 7 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10)

beforeEach(() => {
  const c = installFakeChrome()
  registerInfoSources()
  c.runtime.onMessage.addListener((m: { type: string; codes?: string[] }, _s: unknown, respond: (r: unknown) => void) => {
    if (m.type === 'data.file') respond({ ok: true, value: rules })
    else if (m.type === 'data.rules') respond({ ok: true, value: { dataVersion: 1, scrapedAt: '', rules: {}, subjects: Object.fromEntries((m.codes ?? []).map((k) => [k, { attendance: { minPercent: 80 }, coursera: { required: k.endsWith('c') } }])) } })
    else return false
    return false
  })
})

async function render(node: React.ReactNode) {
  const el = document.createElement('div')
  document.body.replaceChildren(el)
  await act(async () => { createRoot(el).render(node) })
  await wait()
  return el
}
async function noAxeViolations(el: Element) {
  const r = await axe.run(el, { rules: { region: { enabled: false } } })
  expect(r.violations.map((v) => v.id)).toEqual([])
}

const session = (lecturer: string | null, code: string, date: string) => ({ id: `${code}|${date}|07:30`, date, slot: 1, start: '07:30', end: '09:00', code, group: 'SE1801', room: 'P.101', lecturer, online: false, scheduleType: null, attendance: 'present' as const, syncedAt: 1 })

describe('Lecturers view', () => {
  it('lists each lecturer with both addresses, copy and mail-to, subjects and the last session; invalid values get none', async () => {
    await write('timetable', { sessions: [session('anhnd3', 'PRF192', iso(-7)), session('AnhND3', 'PRF192', iso(-1)), session('DanhNT14', 'CSD201', iso(-3)), session('Thầy Minh', 'MAE101', iso(-2))], weeks: {}, lastSync: NOW - 60_000 })
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const el = await render(<LecturersView />)
    const cards = [...el.querySelectorAll('[data-lecturer]')]
    expect(cards.map((c) => c.getAttribute('data-lecturer'))).toEqual(['anhnd3', 'danhnt14', 'thầy minh'])
    const anh = cards[0]!
    expect(anh.textContent).toContain('AnhND3')
    expect([...anh.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['mailto:AnhND3@fe.edu.vn', 'mailto:AnhND3@fpt.edu.vn'])
    expect(anh.textContent).toContain('Preferred')
    expect(anh.textContent).toContain('PRF192 (SE1801)')
    expect(anh.textContent).toContain('Last session')
    expect(cards[2]!.textContent).toContain('no address is derived')
    expect(cards[2]!.querySelectorAll('a')).toHaveLength(0)
    expect(el.querySelector('details summary')!.textContent).toBe('How these addresses are made')
    await act(async () => { anh.querySelector<HTMLButtonElement>('button[aria-label="Copy AnhND3@fe.edu.vn"]')!.click() })
    await wait()
    expect(writeText).toHaveBeenCalledWith('AnhND3@fe.edu.vn')
    expect(el.querySelector('[role="status"]')!.textContent).toBe('Copied AnhND3@fe.edu.vn')
    await noAxeViolations(el)
  })

  it('saves a local display name and note', async () => {
    await write('timetable', { sessions: [session('AnhND3', 'PRF192', iso(-1))], weeks: {}, lastSync: NOW })
    const el = await render(<LecturersView />)
    await act(async () => { el.querySelector<HTMLButtonElement>('button[aria-label="Edit name and note for AnhND3"]')!.click() })
    const [name, note] = [el.querySelector<HTMLInputElement>('form input')!, el.querySelector<HTMLTextAreaElement>('form textarea')!]
    const set = (e: HTMLInputElement | HTMLTextAreaElement, v: string) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value')!.set!.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true })) }
    await act(async () => { set(name, 'Thầy Anh'); set(note, 'Office hours Tue') })
    await act(async () => { el.querySelector<HTMLButtonElement>('form button[type="submit"]')!.click() })
    await wait()
    expect((await read('info.user'))!.lecturerNotes).toEqual({ anhnd3: { displayName: 'Thầy Anh', note: 'Office hours Tue' } })
    expect(el.querySelector('[data-lecturer="anhnd3"]')!.textContent).toContain('Thầy Anh (AnhND3)')
    expect(el.textContent).toContain('Office hours Tue')
  })

  it('names the empty state and its action', async () => {
    const el = await render(<LecturersView />)
    expect(el.textContent).toContain('No lecturers yet')
    expect([...el.querySelectorAll('button')].map((b) => b.textContent)).toContain('Sync this week')
  })
})

const item = (id: string, title: string, days: number) => ({ id, title, type: '', createdAt: `${iso(days)}T08:00`, createdText: '', expiresAt: null, pinned: false, url: `/News/Detail/${id}` })
const NEWS = [
  item('n1', '[Khảo thí] Danh sách sinh viên không đủ điều kiện dự thi FE Fall2026', -1),
  item('n2', '[Khảo thí] Lịch thi FE Fall2026 Half 1', -2),
  item('n3', '[Thư viện] Sách mới tháng 11', -3),
  item('n4', 'Thông báo lịch nghỉ lễ cho cán bộ nhân viên', -4),
]

describe('News view', () => {
  it('lists classified news with priority, unread marks and links to FAP, filters by group and priority', async () => {
    await write('cache:info.news', { entries: { '[]': { value: NEWS, fetchedAt: NOW } } })
    const el = await render(<NewsView />)
    const ids = () => [...el.querySelectorAll('[data-news]')].map((c) => c.getAttribute('data-news'))
    expect(ids()).toEqual(['n1', 'n2', 'n3']) // the staff-only item is hidden
    expect(el.textContent).toContain('3 items, 3 unread')
    const n1 = el.querySelector('[data-news="n1"]')!
    expect(n1.textContent).toContain('Important')
    expect(n1.textContent).toContain('(unread)')
    const a = n1.querySelector('a')!
    expect([a.getAttribute('href'), a.getAttribute('target')]).toEqual(['/News/Detail/n1', '_blank'])
    a.addEventListener('click', (e) => e.preventDefault()) // no navigation in the test DOM
    await act(async () => { a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
    await wait()
    expect(Object.keys((await read('info.state'))!.newsSeen)).toEqual(['n1'])
    expect(el.textContent).toContain('3 items, 2 unread')
    const [group, prio] = [...el.querySelectorAll('select')] as [HTMLSelectElement, HTMLSelectElement]
    const choose = async (s: HTMLSelectElement, v: string) => { await act(async () => { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })) }); await wait() }
    await choose(group, 'exams')
    expect(ids()).toEqual(['n1', 'n2'])
    await choose(prio, 'P2')
    expect(ids()).toEqual(['n2'])
    await choose(prio, 'P4')
    expect(el.textContent).toContain('No news matches these filters')
    await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === 'Show all news')!.click() })
    await wait()
    expect(ids()).toEqual(['n1', 'n2', 'n3'])
    await noAxeViolations(el)
  })

  it('shows the deadline with days left, and documents in their own pane', async () => {
    await write('cache:info.news', { entries: { '[]': { value: [item('t1', `[QLĐT] Thông báo thu học phí học kỳ Spring 2027 đến hết ${iso(5).split('-').reverse().join('/')}`, -1)], fetchedAt: NOW } } })
    await write('cache:info.documents', { entries: { '[]': { value: [{ id: 'd1', name: 'Student handbook', type: 'Guide', createdAt: '2026-10-01T08:00', createdText: '', url: '/Document/Detail/d1', fileUrl: 'https://drive.google.com/file/d/x/view', audience: 'Students' }], fetchedAt: NOW } } })
    const el = await render(<NewsView />)
    expect(el.querySelector('[data-news="t1"]')!.textContent).toContain('in 5 days')
    await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === 'Documents')!.click() })
    await wait()
    const d = el.querySelector('[data-document="d1"]')!
    expect(d.textContent).toContain('Student handbook')
    expect([...d.querySelectorAll('a')].map((x) => x.getAttribute('href'))).toEqual(['/Document/Detail/d1', 'https://drive.google.com/file/d/x/view'])
    expect(daysLeftText('2026-11-20', '2026-11-20')).toBe('today')
  })

  it('offers a read when no news is cached', async () => {
    const el = await render(<NewsView />)
    expect(el.textContent).toContain('No news read yet')
    expect(el.textContent).toContain('FAP could not be reached') // the offline read on open says so
  })
})

describe('watch keywords', () => {
  it('add and remove keywords, refuse a repeat that differs only in accents, and raise a matching item to P1', async () => {
    const el = await render(<WatchKeywords />)
    expect(el.textContent).toContain('No keywords')
    const input = el.querySelector('input')!
    const add = async (v: string) => {
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })) })
      await act(async () => { el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
      await wait()
    }
    await add('Học bổng')
    await add('hoc bong')
    expect((await read('info.user'))!.watchKeywords).toEqual(['Học bổng'])
    await act(async () => { await write('cache:info.news', { entries: { '[]': { value: [item('w1', 'Thông báo xét học bổng kỳ Spring 2027', -1)], fetchedAt: NOW } } }) })
    expect((await newsFeed()).list[0]!.cls).toMatchObject({ priority: 'P1', personal: ['watch:hoc bong'] })
    await act(async () => { el.querySelector<HTMLButtonElement>('button[aria-label="Remove Học bổng"]')!.click() })
    await wait()
    expect((await read('info.user'))!.watchKeywords).toEqual([])
    await act(async () => { await setWatchKeywords(['  a  ', 'A', '']) })
    expect((await read('info.user'))!.watchKeywords).toEqual(['a'])
  })
})

describe('Today providers', () => {
  it('register attendance risk, important news and Coursera in the R3.1 order', () => {
    clearTodayProviders()
    registerInfoToday()
    expect(todayProviders().map((p) => [p.id, p.order, p.attention])).toEqual([
      ['attendanceRisk', TODAY_ORDER.attendanceRisk, true], ['newsP1', TODAY_ORDER.newsP1, true], ['courseraDue', TODAY_ORDER.courseraDue, true],
    ])
  })

  it('turn risks, unread P1 news and Coursera warnings into items that open their section', () => {
    const ref = { id: 'c1', termId: 't', label: 'Programming Fundamentals (PRF192) (SE1801)', code: 'PRF192' }
    const att = { courseId: 'c1', termId: 't', code: 'PRF192', group: 'SE1801', rows: [], total: 20, absent: 4, notYet: 0, exempt: 0 }
    const items = attendanceItems([{ ref, attendance: att, fetchedAt: 1, risk: attendanceRisk(att, null) }, { ref: { ...ref, id: 'c2' }, attendance: { ...att, absent: 0 }, fetchedAt: 1, risk: attendanceRisk({ ...att, absent: 0 }, null) }])
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: 'PRF192 · Programming Fundamentals', detail: '4 of 4 allowed absences used · No absence left', tone: 'danger', when: 'Last chance' })
    const cls = { tag: 'exam-office', families: ['exam-eligibility'], priority: 'P1' as const, deadline: null, term: {}, campus: null, expires: null, personal: [], hidden: false, reposted: false }
    const n = { item: item('n1', 'T', -1), cls, detail: null, seen: false }
    expect(newsItems([n, { ...n, seen: true }], NOW)).toEqual([{ id: 'news:n1', title: 'T', detail: 'Important for you', tone: 'warning', when: 'new', link: { tab: 'info', sub: 'news', params: { id: 'n1' } } }])
    expect(courseraItems([{ courseId: 'c3', code: 'MKT101c', feDate: '2026-11-27', daysLeft: 5 }])[0]).toMatchObject({ title: 'MKT101c: finish the Coursera courses', tone: 'danger', when: 'in 5 days', link: { tab: 'info', sub: 'status', params: { id: 'c3' } } })
    expect(groupsOf(['results', 'tuition'])).toEqual(['action', 'results'])
    expect(groupsOf(['library'])).toEqual(['other'])
  })
})
