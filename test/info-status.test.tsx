// @vitest-environment happy-dom
// INF-5.2: Info, Status and the exams overview in Schedule, Exams (info R5.1 to R5.4, R4.3, R6.1 to R6.3).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { readFileSync } from 'node:fs'
import axe from 'axe-core'
import { installFakeChrome } from './helpers/fake-chrome'
import type { Exam } from '../src/features/scheduler/types'

const SHEET = readFileSync('test/fixtures/en/marksheet-current-hcm202.partial.html', 'utf8')
const get = vi.fn(async (route: string) => (route.startsWith('/Report/Grade?termId=t&courseId=c2')
  ? { ok: true, value: new DOMParser().parseFromString(`<html><body>${SHEET}</body></html>`, 'text/html'), fetchedAt: Date.now() }
  : { ok: false, error: { kind: 'network', message: 'offline' } }))
vi.mock('../src/content/fap/queue', () => ({
  queuedGet: (route: string) => get(route),
  queuedGetJson: vi.fn(async () => ({ ok: false, error: { kind: 'network', message: 'offline' } })),
  queue: { current: { pending: 0, waiting: null, stopped: false }, subscribe: () => () => {} },
  BUDGET_BUSY: 'request budget busy',
}))
const { StatusView } = await import('../src/features/info/views/StatusView')
const { ExamsView, setExamExtras } = await import('../src/features/scheduler/views/ExamsView')
const { ExamFooter, ExamTags, resultsDue, isResit } = await import('../src/features/info/views/ExamExtras')
const { registerInfoSources } = await import('../src/features/info/sources')
const { registerGradeSources } = await import('../src/features/grades/sources')
const { resetCourses } = await import('../src/features/grades/courses')
const { resetAttendance } = await import('../src/features/grades/attendance')
const { parseAttendanceSheet } = await import('../src/features/grades/parse/attendance')
const { read, write } = await import('../src/shared/storage/catalog')

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const wait = () => act(async () => { for (let i = 0; i < 15; i++) await new Promise((r) => setTimeout(r, 0)) })
const rules = JSON.parse(readFileSync('data/flm/subject-rules.json', 'utf8'))
const NOW = Date.now()
const iso = (days: number) => new Date(NOW + 7 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10)

beforeEach(() => {
  const c = installFakeChrome()
  registerInfoSources()
  registerGradeSources()
  resetCourses()
  resetAttendance()
  get.mockClear()
  c.runtime.onMessage.addListener((m: { type: string; codes?: string[] }, _s: unknown, respond: (r: unknown) => void) => {
    if (m.type === 'data.rules') respond({ ok: true, value: { dataVersion: 1, scrapedAt: '', rules: {}, subjects: Object.fromEntries((m.codes ?? []).map((k) => [k, rules.subjects[k] ?? null])) } })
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
const COURSES = [
  { id: 'c1', termId: 't', label: 'Programming Fundamentals (PRF192) (SE1801)', code: 'PRF192' },
  { id: 'c2', termId: 't', label: 'Data analysis (ADA201c) (SE1801)', code: 'ADA201c' },
]
const key = (o: Record<string, string>) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k]]))
const rows = (absent: number) => Array.from({ length: 20 }, (_, i) => `<tr><td>${i + 1}</td><td>Monday 05/10/2026</td><td>07:30 - 09:00</td><td>P.1</td><td>AnhND3</td><td>SE1801</td><td><span class="attendance-status attendance-status--${i < absent ? 'absent' : 'present'}">x</span></td><td></td></tr>`).join('')
const sheet = (absent: number) => parseAttendanceSheet(new DOMParser().parseFromString(`<html><body><table class="attendance-session-sheet"><tbody>${rows(absent)}</tbody></table></body></html>`, 'text/html'))
const exam = (over: Partial<Exam>): Exam => ({ id: 'x', date: iso(5), start: '07:30', end: '09:00', room: '011', code: 'ADA201c', name: 'Data analysis', type: 'FE', typeRaw: 'FE', format: null, publishDate: null, attendanceNote: '', note: '', past: false, syncedAt: 1, ...over })

async function seed() {
  await write('cache:grades.termCourses', { entries: { '[]': { value: { terms: [{ id: 't', name: 'Fall2026', current: true }], selectedTermId: 't', courses: COURSES }, fetchedAt: NOW } } })
  await write('cache:grades.attendance', { entries: { [key({ termId: 't', courseId: 'c1' })]: { value: sheet(3), fetchedAt: NOW }, [key({ termId: 't', courseId: 'c2' })]: { value: sheet(0), fetchedAt: NOW } } })
  await write('cache:info.unread', { entries: { '[]': { value: { hasUnread: true }, fetchedAt: NOW } } })
  await write('cache:info.bell', { entries: { '[]': { value: [
    { id: 'b1', linkUrl: '/Report/Grade', sourceCode: 'GRADE', isRead: false, title: 'New grade published', time: '06/10/2026 23:14' },
    { id: 'b2', linkUrl: '', sourceCode: 'X', isRead: true, title: 'Old notice', time: '01/10/2026 08:00' },
  ], fetchedAt: NOW } } })
  await write('exams', { exams: [exam({})], lastSync: NOW })
}

describe('Status view', () => {
  it('lists each course with grade status, attendance risk and Coursera, then FAP notifications', async () => {
    await seed()
    const el = await render(<StatusView />)
    const c1 = el.querySelector('[data-status-course="c1"]')!
    expect(c1.textContent).toContain('PRF192 · Programming Fundamentals')
    expect(c1.textContent).toContain('Absent 15%')
    expect(c1.textContent).toContain('1 absence left')
    expect(c1.textContent).not.toContain('Coursera')
    const c2 = el.querySelector('[data-status-course="c2"]')!
    expect(c2.textContent).toContain('Coursera courses completed')
    expect(c2.textContent).toContain('in 5 days: finish Coursera first')
    const box = c2.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(box.checked).toBe(false)
    await act(async () => { box.click() })
    await wait()
    expect((await read('info.user'))!.courseraDone).toEqual({ c2: true })
    expect(box.checked).toBe(true)
    expect(c2.textContent).not.toContain('finish Coursera first')
    expect(el.textContent).toContain('You have unread notifications')
    const links = [...el.querySelectorAll('[aria-label="Latest FAP notifications"] a')]
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['New grade published', '/Report/Grade']])
    expect(el.textContent).toContain('Old notice')
    expect(el.textContent).toContain('Background refresh: on, every 6 min')
    const r = await axe.run(el, { rules: { region: { enabled: false } } })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it('says when background refresh is off', async () => {
    await write('settings', { 'background.enabled': false })
    const el = await render(<StatusView />)
    expect(el.textContent).toContain('Background refresh: off')
  })
})

describe('Schedule, Exams overview', () => {
  it('marks resits, links to the grade status, and offers a mark sheet refresh once results are due', async () => {
    await seed()
    await write('exams', { exams: [
      exam({ id: 'a', type: '2NDFE', typeRaw: '2NDFE', date: iso(-10), past: true, publishDate: iso(-1) }),
      exam({ id: 'b', code: 'PRF192', name: 'Programming', date: iso(3), publishDate: iso(12) }),
    ], lastSync: NOW })
    setExamExtras({ Tags: ExamTags, Footer: ExamFooter })
    const el = await render(<ExamsView now={() => NOW} />)
    const upcoming = el.querySelector('[aria-label="Upcoming exams"]')!
    expect(upcoming.textContent).toContain('Grade status')
    expect(upcoming.textContent).not.toContain('Refresh mark sheet')
    await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Past'))!.click() })
    await wait()
    const past = el.querySelector('[aria-label="Past exams"]')!
    expect(past.textContent).toContain('Resit')
    const btn = past.querySelector<HTMLButtonElement>('button[aria-label="Refresh the mark sheet of ADA201c"]')!
    await act(async () => { btn.click() })
    await wait()
    expect(get).toHaveBeenCalledWith('/Report/Grade?termId=t&courseId=c2')
    expect(past.querySelector('[role="status"]')!.textContent).toBe('Mark sheet read: average 7.9.')
    expect(isResit(exam({ type: '2NDPE' }))).toBe(true)
    expect(resultsDue(exam({ publishDate: 'TBA' }), iso(0))).toBe(false)
  })
})
