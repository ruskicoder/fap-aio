// INF-1.2: news, document and attendance sources (info R7.1, R7.2, R7.6, R4.1), and the attendance and news
// alert paths of INF-6.1 end to end, from a cache write to the inbox (info R4.4, R7.7, R7.8, R9.3).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseHTML } from 'linkedom'
import { installFakeChrome, type FakeChrome } from './helpers/fake-chrome'

vi.mock('../src/content/fap/queue', () => ({
  queuedGet: vi.fn(async () => ({ ok: false, error: { kind: 'network' } })),
  queuedGetJson: vi.fn(async () => ({ ok: false, error: { kind: 'network' } })),
  queue: { current: { pending: 0, waiting: null, stopped: false }, subscribe: () => () => {} },
}))
const { parseNewsList, parseNewsDetail, parseDocuments, fapDateTime } = await import('../src/features/info/parse')
const { registerInfoSources, INFO_ATTENDANCE, INFO_ATTENDANCE_COURSES } = await import('../src/features/info/sources')
const { bodyDeadline } = await import('../src/features/info/news')
const { courseAttendance, sightingsFromAttendance, currentRisks } = await import('../src/features/info/attendance')
const { buildDirectory } = await import('../src/features/info/lecturers')
const { checkAttendance, checkNews, wireInfoAlerts } = await import('../src/features/info/alerts')
const { newsFeed, markNewsSeen, detailsWanted } = await import('../src/features/info/news-feed')
const { parseAttendanceSheet } = await import('../src/features/grades/parse/attendance')
const { sources, LayoutChangedError } = await import('../src/content/fap/registry')
const { loadPanelState } = await import('../src/content/panel/store')
const { read, write } = await import('../src/shared/storage/catalog')
const { dataClient } = await import('../src/content/data-client')

const doc = (f: string) => parseHTML(readFileSync(`test/fixtures/${f}`, 'utf8')).document
const html = (body: string, lang = 'en') => parseHTML(`<html lang="${lang}"><body>${body}</body></html>`).document
const rules = JSON.parse(readFileSync('data/news/news-rules.json', 'utf8'))
const NOW = Date.parse('2026-11-17T09:00:00+07:00')

describe('dates', () => {
  it('read en M/d/yyyy with AM or PM and vi dd/MM/yyyy, and refuse impossible dates', () => {
    expect(fapDateTime('10/9/2026 1:25 PM', 'en')).toBe('2026-10-09T13:25')
    expect(fapDateTime('10/9/2026 12:05 AM', 'en')).toBe('2026-10-09T00:05')
    expect(fapDateTime('09/10/2026 13:25', 'vi')).toBe('2026-10-09T13:25')
    expect(fapDateTime('25/10/2026', 'en')).toBe('2026-10-25')
    expect(fapDateTime('2/39/5053 4:58 NO', 'en')).toBeNull()
    expect(fapDateTime('-', 'vi')).toBeNull()
  })
})

describe('news list', () => {
  it('reads 20 rows by column position, the same ids and titles in en and vi', () => {
    const en = parseNewsList(doc('en/news-list.html'))
    const vi = parseNewsList(doc('vi/news-list.html'))
    expect(en).toHaveLength(20)
    expect(en[0]).toMatchObject({ id: '55k51175-l0ds-1573-3026-320ngr40a83g', title: '[Sgdv lbv] Sgiv hu oce rid pgh kys YEI680 (Rmad 1, ML98)', type: 'Lbgiv rvg Sgdv Lbv', pinned: false, expiresAt: null, url: '/News/Detail/55k51175-l0ds-1573-3026-320ngr40a83g' })
    expect(en[0]!.createdAt).toBe('2026-03-12T09:35')
    expect(vi[0]!.createdAt).toBe('2026-10-05T21:35')
    expect(vi.map((n) => [n.id, n.title])).toEqual(en.map((n) => [n.id, n.title]))
  })

  it('takes the pinned mark, the expiry and a missing type, falls back when columns move, and knows the empty list', () => {
    const row = (cells: string) => `<table class="fap-sheet"><tbody><tr>${cells}</tr></tbody></table>`
    const [a] = parseNewsList(html(row('<td>1</td><td><a href="/News/Detail/g1">[QLĐT] Thông báo</a></td><td>\u2014</td><td>25/10/2026 00:00</td><td><i class="ri-pushpin-fill"></i></td><td>20/10/2026 08:00</td><td>x</td>'), 'vi'))
    expect(a).toMatchObject({ id: 'g1', type: '', expiresAt: '2026-10-25', pinned: true, createdAt: '2026-10-20T08:00' })
    const [b] = parseNewsList(html(row('<td><a href="/News/Detail/g2?x=1">Moved</a></td><td>10/20/2026 8:00 PM</td>')))
    expect(b).toMatchObject({ id: 'g2', title: 'Moved', createdAt: '2026-10-20T20:00', type: '' })
    expect(parseNewsList(html('<div class="content-page"><div class="fap-empty-state">None</div></div>'))).toEqual([])
    expect(() => parseNewsList(html('<div class="content-page"></div>'))).toThrow(LayoutChangedError)
  })
})

describe('documents', () => {
  it('reads name, type, audience and a direct file link by position; unreadable dates keep their text', () => {
    const en = parseDocuments(doc('en/documents-list.html'))
    expect(en).toHaveLength(10)
    expect(en[0]).toMatchObject({ id: '11h5m597-i565-13a7-8152-ftd891ik4nap', name: 'Mtof saahsagb', type: '', fileUrl: 'https://flm.fpt.edu.vn', audience: 'Gtvfmklo, Knbgklb', createdAt: '', createdText: '2/39/5053 4:58 NO', url: '/Document/Detail/11h5m597-i565-13a7-8152-ftd891ik4nap' })
    expect(en[1]).toMatchObject({ type: 'Uro itc Siv eav', fileUrl: null })
    expect(parseDocuments(doc('vi/documents-list.html')).map((d) => d.id)).toEqual(en.map((d) => d.id))
    expect(() => parseDocuments(html('<p>nothing</p>'))).toThrow(LayoutChangedError)
  })
})

describe('news detail', () => {
  it('reads campus and expiry by their icons, outside links without e-mail redirects, and the body', () => {
    const vi = parseNewsDetail(doc('vi/news-detail-tuition.html'))
    expect(vi).toMatchObject({ campus: 'Sc su KK. Kh Itv Givo', expires: '2026-10-21', links: ['https://www.youtube.com/watch?v=3pgDhyGrBAy', 'http://fap.edu.vn/'], attachments: [] })
    expect(vi.body).toContain('21/10/2026')
    const en = parseNewsDetail(doc('en/news-detail-tuition.html'))
    expect([en.campus, en.expires]).toEqual(['Sc su KK. Kh Itv Givo', null]) // the anonymized expiry is not a date
    const a = parseNewsDetail(html('<h1 class="fap-news-detail-title">T</h1><div class="fap-news-content">x</div><div class="fap-news-attachment"><button class="js-open-file-attachment" data-file-ref="f1.pdf">Form.pdf</button></div>'))
    expect(a.attachments).toEqual([{ name: 'Form.pdf', fileRef: 'f1.pdf' }])
    expect(() => parseNewsDetail(html('<p>x</p>'))).toThrow(LayoutChangedError)
  })

  it('takes the latest date after "đến" in the deadline phrasings as the body deadline', () => {
    expect(bodyDeadline('Đăng ký từ ngày 01/09/2026 đến ngày 15/09/2026; bổ sung đến hết ngày 20/09/2026.', rules)).toBe('2026-09-20')
    expect(bodyDeadline('Thời hạn nộp: 05/10/2026.', rules)).toBe('2026-10-05')
    expect(bodyDeadline('Không có hạn.', rules)).toBeNull()
  })
})

describe('registration', () => {
  beforeEach(() => { installFakeChrome() })
  it('registers news (10 min), details (7 days) and documents (6 h); attendance ids are the GRD-7.4 sources', () => {
    registerInfoSources()
    const by = Object.fromEntries(sources().map((s) => [s.id, s]))
    expect([by['info.news']!.cacheTtlMs, by['info.newsDetail']!.cacheTtlMs, by['info.documents']!.cacheTtlMs]).toEqual([600_000, 604_800_000, 21_600_000])
    expect(by['info.news']!.route({})).toBe('/News?pageIndex=1&pageSize=20&SortBy=CreatedAt&IsDesc=true')
    expect(by['info.newsDetail']!.route({ id: 'g1' })).toBe('/News/Detail/g1')
    expect(by['info.documents']!.route({})).toBe('/Document?pageIndex=1&pageSize=20&SortBy=CreatedAt&IsDesc=true')
    expect([INFO_ATTENDANCE_COURSES, INFO_ATTENDANCE]).toEqual(['grades.attendanceTerm', 'grades.attendance'])
  })
})

// ---- attendance: one parser, two consumers ----------------------------------------------------------

const sessionRows = (absent: number, total = 20) => Array.from({ length: total }, (_, i) => {
  const state = i < absent ? 'absent' : i < 10 ? 'present' : 'pending'
  return `<tr><td>${i + 1}</td><td>Monday ${String((i % 28) + 1).padStart(2, '0')}/10/2026</td><td>07:30 - 09:00</td><td>P.101</td><td>${i < 10 ? 'AnhND3' : 'anhnd3'}</td><td>SE1801</td><td><span class="attendance-status attendance-status--${state}">x</span></td><td></td></tr>`
}).join('')
const sheetHtml = (absent: number) => html(`<table class="fap-sheet attendance-session-sheet"><tbody>${sessionRows(absent)}</tbody></table>`)
const REF = { id: 'c1', termId: 't26', label: 'Programming (PRF192) (SE1801)', code: 'PRF192' }

describe('attendance', () => {
  it('turns the GRD-7.4 sheet into CourseAttendance and lecturer sightings', () => {
    const real = courseAttendance({ id: 'x', termId: 't', label: 'L', code: 'RSE663' }, parseAttendanceSheet(parseHTML(`<html><body>${readFileSync('test/fixtures/en/attendance-vnr202.partial.html', 'utf8')}</body></html>`).document))
    expect(real).toMatchObject({ code: 'RSE663', group: 'Vhsy3_NE9112', total: 10, absent: 0 })
    expect(real.rows[0]).toEqual({ date: '2026-10-07', slot: '15:00 - 17:15', room: 'KSK 699', lecturer: 'kghtm2', status: 'exempt' })
    const c = courseAttendance(REF, parseAttendanceSheet(sheetHtml(3)))
    expect([c.total, c.absent, c.notYet]).toEqual([20, 3, 10])
    const dir = buildDirectory(sightingsFromAttendance([c]))
    expect(dir).toHaveLength(1)
    expect(dir[0]).toMatchObject({ key: 'anhnd3', subjects: [{ code: 'PRF192', group: 'SE1801' }] })
  })
})

// ---- alert paths end to end ------------------------------------------------------------------------

let c: FakeChrome
const minPercent: Record<string, number> = {}
beforeEach(() => {
  c = installFakeChrome()
  c.runtime.onMessage.addListener((m: { type: string; codes?: string[] }, _s: unknown, respond: (r: unknown) => void) => {
    if (m.type === 'data.rules') respond({ ok: true, value: { dataVersion: 1, scrapedAt: '', rules: {}, subjects: Object.fromEntries((m.codes ?? []).map((k) => [k, { attendance: { minPercent: minPercent[k] ?? 80 }, coursera: { required: false } }])) } })
    else if (m.type === 'data.file') respond({ ok: true, value: rules })
    else respond({ ok: true, value: { shown: false } })
    return false
  })
})
const alertsOf = async (kind: string) => ((await read('alerts'))?.items ?? []).filter((a) => a.kind === kind)
const termPage = (termId: string) => ({ terms: [{ id: termId, name: 'Fall2026', current: false }], selectedTermId: termId, courses: [REF], selectedCourseId: null, sheet: null })
const putSheet = (absent: number, termId = 't26') => write(`cache:${INFO_ATTENDANCE}`, { entries: { [JSON.stringify([['courseId', 'c1'], ['termId', termId]])]: { value: parseAttendanceSheet(sheetHtml(absent)), fetchedAt: NOW } } })
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)) }

describe('attendance alerts', () => {
  it('alert a current-term course once per level, open it in Info, Status, and ignore other terms', async () => {
    await write(`cache:${INFO_ATTENDANCE_COURSES}`, { entries: { '[]': { value: termPage('t26'), fetchedAt: NOW } } })
    await putSheet(2)
    expect(await checkAttendance()).toBe(0) // 2 of 4 allowed: safe
    await putSheet(3)
    expect(await checkAttendance()).toBe(1)
    expect(await checkAttendance()).toBe(0)
    const [a] = await alertsOf('attendance')
    expect([a!.title, a!.dedupeKey, a!.link]).toEqual(['PRF192: one absence left', 'attendance|c1|warning', { tab: 'info', sub: 'status', params: { id: 'c1' } }])
    expect(a!.detail).toBe('3 absences of 4 allowed (80% attendance needed).')
    await putSheet(9, 'old-term')
    expect(await checkAttendance()).toBe(0)
    expect((await currentRisks()).map((r) => r.risk.level)).toEqual([])
  })

  it('use the syllabus requirement: at 100 % one absence fails', async () => {
    minPercent.PRF192 = 100
    dataClient().clear() // the tab's client caches rubric replies
    await write(`cache:${INFO_ATTENDANCE_COURSES}`, { entries: { '[]': { value: termPage('t26'), fetchedAt: NOW } } })
    await putSheet(1)
    expect(await checkAttendance()).toBe(1)
    expect((await alertsOf('attendance'))[0]!.dedupeKey).toBe('attendance|c1|failed')
    delete minPercent.PRF192
    dataClient().clear()
  })
})

const item = (id: string, title: string, createdAt: string) => ({ id, title, type: '', createdAt, createdText: createdAt, expiresAt: null, pinned: false, url: `/News/Detail/${id}` })
const putNews = (list: ReturnType<typeof item>[]) => write('cache:info.news', { entries: { '[]': { value: list, fetchedAt: NOW } } })

describe('news alerts', () => {
  it('alert P1 items that meet the rule, once, never for a repost or a staff-only item', async () => {
    await putNews([
      item('n1', '[Khảo thí] Danh sách sinh viên không đủ điều kiện dự thi FE Fall2026', '2026-11-01T08:00'),
      item('n2', '[Thư viện] Sách mới tháng 11', '2026-11-16T08:00'),
    ])
    expect(await checkNews(NOW)).toBe(1)
    expect(await checkNews(NOW)).toBe(0)
    const [a] = await alertsOf('news')
    expect([a!.title, a!.dedupeKey, a!.link]).toEqual(['[Khảo thí] Danh sách sinh viên không đủ điều kiện dự thi FE Fall2026', 'news|n1|P1', { tab: 'info', sub: 'news', params: { id: 'n1' } }])
    // FAP reposts the item with a new id: one item, marked reposted, no second alert (R7.8).
    await putNews([item('n3', '[Khảo thí] Danh sách sinh viên không đủ điều kiện dự thi FE Fall2026', '2026-11-10T08:00')])
    expect(await checkNews(NOW)).toBe(0)
  })

  it('classify the feed with details, drop hidden items, merge reposts and keep read marks', async () => {
    await putNews([
      item('a', '[QLĐT] Thông báo thu học phí học kỳ Spring 2027', '2026-11-12T08:00'),
      item('b', '[QLĐT] Thông báo thu học phí học kỳ Spring 2027', '2026-11-02T08:00'),
      item('s', 'Thông báo lịch nghỉ lễ cho cán bộ nhân viên', '2026-11-10T08:00'),
    ])
    await write('cache:info.newsDetail', { entries: { [JSON.stringify([['id', 'a']])]: { value: { campus: 'X', expires: null, links: [], attachments: [], body: 'Nộp học phí đến hết ngày 25/11/2026.' }, fetchedAt: NOW } } })
    await markNewsSeen('a', NOW)
    const feed = await newsFeed()
    const a = feed.list.find((n) => n.item.id === 'a')!
    expect(a).toMatchObject({ seen: true, cls: { priority: 'P1', deadline: '2026-11-25', reposted: true } })
    expect(feed.list.map((n) => n.item.id)).not.toContain('b')
    expect(feed.list.find((n) => n.item.id === 's')).toBeUndefined()
    expect(detailsWanted(feed.list)).toEqual([])
    expect(await checkNews(NOW)).toBe(1) // P1 with a deadline within 14 days
  })

  it('fire from the cache writes once the alerts are wired', async () => {
    wireInfoAlerts()
    await write(`cache:${INFO_ATTENDANCE_COURSES}`, { entries: { '[]': { value: termPage('t26'), fetchedAt: NOW } } })
    await putSheet(4)
    await flush()
    expect((await alertsOf('attendance')).map((a) => a.dedupeKey)).toEqual(['attendance|c1|last-chance'])
    await putNews([item('n9', '[Khảo thí] Danh sách sinh viên không đủ điều kiện dự thi PE Fall2026', '2026-11-01T08:00')])
    await flush()
    expect((await alertsOf('news')).map((a) => a.dedupeKey)).toEqual(['news|n9|P1'])
  })
})

describe('panel state', () => {
  beforeEach(() => { installFakeChrome() })
  it('keeps a stored Grades, Attendance route instead of resetting the panel', async () => {
    const s = { mode: 'docked', floating: { x: 1, y: 2, width: 400, height: 600 }, dockedWidth: 420, collapsed: false, route: { tab: 'grades', sub: 'attendance' }, density: 'comfortable' }
    await write('panel.state', s as never)
    expect(await loadPanelState({ width: 1280, height: 800 })).toMatchObject({ mode: 'docked', dockedWidth: 420, route: { tab: 'grades', sub: 'attendance' } })
  })
})
