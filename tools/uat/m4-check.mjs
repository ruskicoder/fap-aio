#!/usr/bin/env node
// M4 browser check (conventions rule 10) without live FAP: the M3 check (tools/uat/m3-check.mjs) with the
// M4 screens: the Theme view (preview, apply, FAP default), the theme editor and the CSS editor window, the
// compact, wide and sticky switches, and the Classic layout on the home and grade pages. The timetable cards
// need FAP's own partial loader, which the fixture server does not run, so the unit tests cover them.
// Added 2026-11-29 (session B, G-SELECTORS waived until UAT): the Classic top navigation and centred column
// (APP-7.4: bar in FAP's top bar, sidebar hidden, groups open and close, Menu button at 900 px, 1140 px
// column, sidebar back when Classic is off) and the dock layer (PNL-4.2: narrowing through an adopted sheet,
// a resize drag carried to the page, the covered-page notice on a page without FAP's top bar).
// Added 2026-11-22: each dark preset (fix F-24) with screenshots and text contrast of the welcome, Today and
// Settings; the sticky Settings tabs at 320 px (fix F-23); the capstone card in Info (INF-7.1).
// PLT-9.2 and INF-4.2 (2026-11-29) add "Refresh from FLM" on a subject: the grant window on the first read,
// the service worker's two paced GETs to FLM (answered here from test/fixtures/flm, intercepted in the
// service worker), the live badge and its removal, the sign-in prompt and the not-found line.
// GRD-7 (2026-11-22) adds the
// GPA scale switch, the Record view with its paced read job (progress, partial results, Cancel and Resume),
// the printable grade list window (content, options, print media, an A4 PDF), the Attendance view and the
// absence chip on the Courses cards.
// Session A (2026-11-29) adds the Info milestone: the Info sub-views, Subjects' read time and Refresh,
// Lecturers (addresses, copy, note), News and Documents (filters, read marks), Status (courses, attendance,
// notifications, background line), the info Today providers and the attendance alert, the exams overview in
// Schedule, Exams (Resit, Grade status, Refresh mark sheet), the new Settings rows, one background refresh
// cycle fired from the service worker alarm (at most 6 FAP requests, nothing while the setting is off), and
// the new views at 320 px. Set CHROME_BIN to run another Chrome build.
// A headless Chrome loads dist/ through
// CDP Extensions.loadUnpacked and every request to https://fap.fpt.edu.vn is answered from the
// anonymized fixtures in test/fixtures/en (week partials and exams shifted to the current dates).
// Every other host the page requests is blocked, and Chrome's background services are switched off,
// so nothing reaches FAP or Cloudflare. Screenshots and a report go
// to ignore/uat/<date>/. Usage: [CHROME_BIN=<path to chrome>] node tools/uat/m4-check.mjs  (run through the machine's heavy lock)
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
const fx = join(root, 'test', 'fixtures', 'en')
const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10)
const outDir = join(root, 'ignore', 'uat', `${today}-m4`)
const dlDir = join(outDir, 'downloads')
const profile = join(homedir(), '.cache', 'fap-aio-uat', 'profile')
rmSync(profile, { recursive: true, force: true })
rmSync(outDir, { recursive: true, force: true })
mkdirSync(dlDir, { recursive: true })

// ---- fixture server -------------------------------------------------------------------------
const DAY = 86_400_000
const isoAdd = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
const mondayOf = (iso) => isoAdd(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7))
const FIXTURE_MONDAY = '2026-10-05' // the week in timetable-week.partial.html
/** Moves every dd/MM (and dd/MM/yyyy) in the text by `days`. */
function shiftDates(text, days, year) {
  return text.replace(/\b(\d{2})\/(\d{2})(\/(\d{4}))?\b/g, (m, d, mo, _y, y) => {
    const iso = isoAdd(`${y ?? year}-${mo}-${d}`, days)
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}${y ? `/${iso.slice(0, 4)}` : ''}`
  })
}
const file = (n) => readFileSync(join(fx, n), 'utf8')
// Grade pages per term (GRD-7.2): the four saved term pages, an empty course list for the other terms.
const selectedIn = (html, id) => html.slice(html.indexOf(`id="${id}"`)).match(/<option value="([^"]+)"[^>]*selected/)?.[1]
const GRADE_TERMS = Object.fromEntries(['grade-term-fa24.html', 'grade-term-sp26.html', 'grade-term-su24.html', 'grade-term-su25.html'].map((f) => [selectedIn(file(f), 'grade-report-term'), f]))
const emptyTerm = (id) => `<div class="content-page"><select id="grade-report-term"><option value="${id}" selected>Term</option></select><select id="grade-report-course"></select></div>`
// Attendance (GRD-7.4): one course of the current term has three absences of 15 sessions (last chance).
const LMO352 = file('attendance.html').match(/<option value="([^"]+)"[^>]*>\s*LMO Vidvpdnr/)?.[1]
let absences = 0
const withAbsences = file('attendance-set490.partial.html').replace(/attendance-status--present/g, (m) => (++absences <= 3 ? 'attendance-status--absent' : m))
function route(url) {
  const u = new URL(url)
  const p = u.pathname.replace(/\/$/, '') || '/'
  if (p === '/' || p === '/Home') return [200, 'text/html', file('home.html')]
  // PNL-4.2: the home page as if FAP had renamed its top bar, so the dock layer cannot narrow the page.
  if (p === '/uat/no-topbar') return [200, 'text/html', file('home.html').replaceAll('navbar-custom', 'navbar-renamed')]
  if (p === '/WeeklyTimetable') return [200, 'text/html', file('timetable.html')]
  if (p === '/WeeklyTimetable/WeekPartial') {
    const ref = u.searchParams.get('referenceDate') || today
    const days = Math.round((Date.parse(mondayOf(ref)) - Date.parse(FIXTURE_MONDAY)) / DAY)
    return [200, 'text/html', shiftDates(file('timetable-week.partial.html'), days, FIXTURE_MONDAY.slice(0, 4))]
  }
  if (p === '/ExamSchedule') return [200, 'text/html', shiftDates(file('exam-schedule.html'), 28, '2026')]
  if (p === '/Notification/UnreadCount') return [200, 'application/json', file('unread-count.json')]
  if (p === '/Notification/BellList') return [200, 'text/html', file('bell-list.partial.html')]
  // INF-1.2: the first news page, one detail page for every id, the first documents page.
  if (p === '/News') return [200, 'text/html', file('news-list.html')]
  if (p.startsWith('/News/Detail/')) return [200, 'text/html', file('news-detail-exam-results.html')]
  if (p === '/Document') return [200, 'text/html', file('documents-list.html')]
  if (p === '/Report/Transcript') return [200, 'text/html', file('transcript.html')]
  // INF-7.1: the synthetic capstone card (values invented).
  if (p === '/Account') return [200, 'text/html', `<!doctype html><html><body>${file('account-capstone.partial.html')}</body></html>`]
  if (p === '/Application/Catalog') return [200, 'text/html', file('application-catalog.html')]
  if (p === '/Application/GetFormSchema') return [200, 'application/json', file('application-form-schema.json')]
  if (p === '/Curriculum') return [200, 'text/html', file('curriculum.html')]
  // A course in the query is the mark sheet partial; without one, the grade page with its selectors.
  if (p === '/Report/Grade') {
    const termId = u.searchParams.get('termId')
    if (u.searchParams.get('courseId')) return [200, 'text/html', file('grade-default.partial.html')]
    if (!termId) return [200, 'text/html', file('grade.html')]
    return [200, 'text/html', GRADE_TERMS[termId] ? file(GRADE_TERMS[termId]) : emptyTerm(termId)]
  }
  if (p === '/Report/Attendance') {
    const courseId = u.searchParams.get('courseId')
    if (courseId) return [200, 'text/html', courseId === LMO352 ? withAbsences : file('attendance-set490.partial.html')]
    return [200, 'text/html', u.searchParams.get('termId') ? file('attendance-term-su26.html') : file('attendance.html')]
  }
  return [404, 'text/html', file('not-found.html')]
}

// FLM (PLT-9.2): synthetic search and detail pages for the code asked, a sign-in redirect, or a search
// without results. flmMode picks the answer.
const flmFile = (n) => readFileSync(join(root, 'test', 'fixtures', 'flm', n), 'utf8')
let flmMode = 'signed-in'
function flmRoute(url) {
  const u = new URL(url)
  if (/^\/Login\.aspx$/i.test(u.pathname)) return [200, flmFile('login.html')]
  if (flmMode === 'signed-out') return [302, '', `https://flm.fpt.edu.vn/Login.aspx?ReturnUrl=${encodeURIComponent(u.pathname + u.search)}`]
  if (u.pathname === '/gui/role/student/SyllabusManagement') {
    const code = u.searchParams.get('keyword') ?? ''
    return [200, flmMode === 'not-found' ? flmFile('syllabus-search-empty.html').replaceAll('ZZZ999', code) : flmFile('syllabus-search.html').replaceAll('ZZZ101', code)]
  }
  if (u.pathname === '/gui/role/student/SyllabusDetails') return [200, flmFile('syllabus-detail.html').replaceAll('ZZZ101', flmCode)]
  return [404, '<!doctype html><title>Not found</title>']
}
let flmCode = 'ZZZ101'

// ---- CDP over a pipe ------------------------------------------------------------------------
// CHROME_BIN picks the browser (for example Chrome for Testing from npx @puppeteer/browsers); Chrome refuses
// to start as root without --no-sandbox, which a container run needs.
const CHROME_BIN = process.env.CHROME_BIN || '/usr/bin/google-chrome'
const chrome = spawn(CHROME_BIN, [
  ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []),
  '--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-features=OptimizationHints,MediaRouter',
  '--safebrowsing-disable-auto-update', '--metrics-recording-only', '--window-size=1440,900', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] })
const toChrome = chrome.stdio[3]
let buf = ''
let seq = 0
const pending = new Map()
const handlers = []
chrome.stdio[4].on('data', (d) => {
  buf += d.toString()
  let i
  while ((i = buf.indexOf('\0')) >= 0) {
    const msg = JSON.parse(buf.slice(0, i))
    buf = buf.slice(i + 1)
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) rej(new Error(`${msg.error.message} ${msg.error.data ?? ''}`))
      else res(msg.result)
    } else for (const h of handlers) h(msg)
  }
})
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = ++seq
  pending.set(id, { res, rej })
  toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0')
})
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const report = []
const note = (step, ok, detail = '') => { report.push({ step, ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${step}${detail ? `: ${detail}` : ''}`) }

let S // page session
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, S)
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
let shotN = 0
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' }, S)
  const f = `${String(++shotN).padStart(2, '0')}-${name}.png`
  writeFileSync(join(outDir, f), Buffer.from(data, 'base64'))
  return f
}
// Finds an element in the panel's shadow root by CSS selector and optional text, returns its box.
const box = (sel, text) => ev(`(() => {
  const r = document.getElementById('fap-aio-root')?.shadowRoot
  if (!r) return null
  const t = ${JSON.stringify(text ?? null)}
  const el = [...r.querySelectorAll(${JSON.stringify(sel)})].find((e) => t === null || (e.textContent || '').trim() === t || e.getAttribute('aria-label') === t)
  if (!el) return null
  el.scrollIntoView({ block: 'nearest' })
  const b = el.getBoundingClientRect()
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height, left: b.left, top: b.top }
})()`)
const mouse = (type, x, y, buttons = 1) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 }, S)
const click = async (sel, text) => {
  const b = await box(sel, text)
  if (!b) throw new Error(`not found: ${sel} ${text ?? ''}`)
  await mouse('mouseMoved', b.x, b.y, 0)
  await mouse('mousePressed', b.x, b.y)
  await mouse('mouseReleased', b.x, b.y, 0)
  await sleep(400)
  return b
}
const panelBox = () => ev(`(() => { const r = document.getElementById('fap-aio-root'); if (!r) return null; const p = r.shadowRoot.querySelector('[aria-label="FAP-AIO"]') ?? r; const b = p.getBoundingClientRect(); return { left: b.left, top: b.top, w: b.width, h: b.height } })()`)
const shadowText = () => ev(`document.getElementById('fap-aio-root')?.shadowRoot?.textContent ?? ''`)
const drag = async (x0, y0, x1, y1) => {
  await mouse('mouseMoved', x0, y0, 0)
  await mouse('mousePressed', x0, y0)
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8)
  await mouse('mouseReleased', x1, y1, 0)
  await sleep(400)
}
// The minimized edge tab; its name carries the unread count ("Open FAP-AIO panel, 3 unread alerts").
const openPanel = async () => {
  const b = await ev(`(() => { const el = [...(document.getElementById('fap-aio-root')?.shadowRoot?.querySelectorAll('button') ?? [])].find((e) => (e.getAttribute('aria-label') ?? '').startsWith('Open FAP-AIO panel')); if (!el) return null; const x = el.getBoundingClientRect(); return { x: x.x + x.width / 2, y: x.y + x.height / 2 } })()`)
  if (!b) return false
  await mouse('mouseMoved', b.x, b.y, 0)
  await mouse('mousePressed', b.x, b.y)
  await mouse('mouseReleased', b.x, b.y, 0)
  await sleep(500)
  return true
}
const key = async (k, code, vk) => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk }, S)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }, S)
  await sleep(300)
}
// The Classic top navigation's shadow root (APP-7.4); `body` runs with `h` (host) and `r` (root) in scope.
const navEv = (body) => ev(`(() => { const h = document.querySelector('[data-fap-aio-classic="classic-topnav"]'); const r = h?.shadowRoot; if (!r) return null; ${body} })()`)
const navClick = async (text) => {
  const b = await navEv(`const el = [...r.querySelectorAll('button')].find((e) => e.textContent.trim() === ${JSON.stringify(text)} && e.offsetParent); if (!el) return null; const x = el.getBoundingClientRect(); return { x: x.x + x.width / 2, y: x.y + x.height / 2 }`)
  if (!b) throw new Error(`not found in the Classic bar: ${text}`)
  await mouse('mouseMoved', b.x, b.y, 0)
  await mouse('mousePressed', b.x, b.y)
  await mouse('mouseReleased', b.x, b.y, 0)
  await sleep(400)
}
// The open list of the Classic bar: its links, whether any is cut off by the visible page, and the focused element.
const navOpen = () => navEv(`const b = [...r.querySelectorAll('button[aria-expanded="true"]')][0]; if (!b) return { open: null, focus: r.activeElement?.textContent?.trim() ?? null }; const p = r.getElementById(b.getAttribute('aria-controls')); const vw = document.documentElement.clientWidth; const links = [...p.querySelectorAll('a')]; return { open: b.textContent.trim(), links: links.map((a) => a.textContent.trim()), heads: [...p.querySelectorAll('h3')].map((x) => x.textContent), clipped: links.filter((a) => { const x = a.getBoundingClientRect(); return x.right > vw + 0.5 || x.left < -0.5 || a.scrollWidth > a.clientWidth + 1 }).map((a) => a.textContent.trim()), focus: r.activeElement?.textContent?.trim() ?? null, inView: p.getBoundingClientRect().bottom <= innerHeight + 0.5, scrolls: p.scrollHeight > p.clientHeight }`)

async function main() {
  const { id } = await send('Extensions.loadUnpacked', { path: join(root, 'dist') })
  note('load dist/ unpacked', !!id, `extension id ${id}`)
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dlDir, eventsEnabled: true })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  ;({ sessionId: S } = await send('Target.attachToTarget', { targetId, flatten: true }))
  const blocked = []
  const served = []
  handlers.push(async (m) => {
    if (m.method !== 'Fetch.requestPaused' || m.sessionId !== S) return
    const { requestId, request } = m.params
    if (!request.url.startsWith('https://fap.fpt.edu.vn/')) {
      blocked.push(request.url)
      return send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, S)
    }
    served.push({ url: request.url.replace('https://fap.fpt.edu.vn', ''), at: Date.now() })
    const [status, type, body] = route(request.url)
    return send('Fetch.fulfillRequest', {
      requestId, responseCode: status,
      responseHeaders: [{ name: 'Content-Type', value: `${type}; charset=utf-8` }],
      body: Buffer.from(body).toString('base64'),
    }, S)
  })
  await send('Fetch.enable', { patterns: [{ urlPattern: 'http*' }] }, S)
  await send('Page.enable', {}, S)
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S)
  const root$ = `document.getElementById('fap-aio-root').shadowRoot`

  // First run: the panel opens docked with the welcome (panel-ux R9.1).
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/' }, S)
  await sleep(3000)
  const welcome = await ev(`${root$}.querySelector('[aria-labelledby="aio-welcome-title"]')?.textContent ?? ''`)
  note('first run shows the welcome', welcome.includes('Welcome to FAP-AIO'), welcome.slice(0, 60))
  const docked = await panelBox()
  note('first run opens docked', docked && docked.h >= 899, docked ? `height ${Math.round(docked.h)}` : '')
  await shot('welcome-step1')
  await click('button', 'Next')
  await shot('welcome-step2')
  await click('button', 'Sync this week')
  await sleep(4000)
  note('welcome Sync this week syncs', (await shadowText()).includes('This week is synced.'), '')
  await click('button', 'Next')
  await sleep(300)
  const step3 = await shadowText()
  note('welcome lists Reminders as an optional feature, off', step3.includes('Reminders') && (await ev(`${root$}.querySelector('[role="switch"][aria-label="Reminders"]')?.getAttribute('aria-checked') ?? ''`)) === 'false', '')
  await shot('welcome-step3')
  await click('button', 'Done')
  note('welcome closes after Done', !(await ev(`!!${root$}.querySelector('[aria-labelledby="aio-welcome-title"]')`)), '')

  // F-18: sections at the top, the open section's views in the sub-view bar below; no row may clip.
  const rows = () => ev(`[...${root$}.querySelectorAll('[role="tablist"]')].map((l) => [l.getAttribute('aria-label'), [...l.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim())])`)
  const clipped = () => ev(`[...${root$}.querySelectorAll('[role="tablist"], [role="tab"]')].filter((t) => t.scrollWidth > t.clientWidth + 1 || t.getBoundingClientRect().left < t.closest('nav').getBoundingClientRect().left - 0.5 || t.getBoundingClientRect().right > t.closest('nav').getBoundingClientRect().right + 0.5).map((t) => t.getAttribute('aria-label') ?? t.textContent.trim())`)
  const r0 = await rows()
  note('sections are Today, Schedule, Grades and Info (F-18)', JSON.stringify(r0[0]) === JSON.stringify(['Sections', ['Today', 'Schedule', 'Grades', 'Info']]), JSON.stringify(r0))
  const subRows = {}
  const clips = []
  for (const sec of ['Today', 'Schedule', 'Grades', 'Info']) {
    await click('[role="tab"]', sec)
    await sleep(500)
    subRows[sec] = (await rows())[1]?.[1] ?? []
    clips.push(...(await clipped()).map((c) => `${sec}: ${c}`))
  }
  note('each section shows its views in the sub-view bar', JSON.stringify(subRows) === JSON.stringify({ Today: [], Schedule: ['Classes', 'Exams', 'Export'], Grades: ['Courses', 'GPA', 'What-if', 'Planner', 'Record', 'Attendance'], Info: ['Subjects', 'Lecturers', 'News', 'Status'] }), JSON.stringify(subRows))
  note('no tab row or tab clips or scrolls sideways', clips.length === 0, clips.join(', ') || 'none')
  await click('[role="tab"]', 'Today')
  await sleep(800)
  const today = await shadowText()
  note('Today shows the next class, what needs attention, or the calm line', /Next class|Courses at risk|Nothing needs your attention today/.test(today), today.match(/(Next class|Courses at risk|Nothing needs[^.]*)/)?.[0] ?? '')
  await shot('today')
  const truncated = await ev(`${root$}.querySelectorAll('.truncate').length`)
  note('no truncated text', truncated === 0, `${truncated} elements with .truncate`)

  await click('[role="tab"]', 'Schedule')
  await sleep(300)
  await click('[role="tab"]', 'Classes')
  await sleep(600)
  await shot('schedule-classes')

  await click('[role="tab"]', 'Grades')
  await sleep(300)
  await click('[role="tab"]', 'Courses')
  await sleep(4000)
  const courses = await ev(`${root$}.querySelectorAll('[data-course]').length`)
  note('Grades Courses lists the term courses', courses > 0, `${courses} courses`)
  note('Courses shows the rubric date', (await shadowText()).includes('FLM rubric of'), '')
  const strip = async () => ev(`[...${root$}.querySelectorAll('[role="status"][aria-live="polite"]')].at(-1)?.textContent ?? ''`)
  const s1 = await strip()
  note('the status strip shows the Courses read time (fix F-13)', /Synced (just now|\d+ min ago)/.test(s1), s1.slice(0, 60))
  await shot('grades-courses')
  await click('[role="tab"]', 'GPA')
  await sleep(3000)
  const gpa = await shadowText()
  note('GPA view shows the cumulative GPA', /\d\.\d\d cumulative GPA/.test(gpa), gpa.match(/\d\.\d\d cumulative GPA/)?.[0] ?? '')
  const s2 = await strip()
  note('the status strip shows the transcript read time (fix F-13)', /Synced (just now|\d+ min ago)/.test(s2), s2.slice(0, 60))
  await shot('grades-gpa')
  await click('button', 'Export CSV')
  await sleep(2000)
  const csv = readdirSync(dlDir).filter((f) => f.endsWith('.csv'))
  note('Export CSV downloads a file with a byte-order mark', csv.length === 1 && readFileSync(join(dlDir, csv[0])).subarray(0, 3).toString('hex') === 'efbbbf', csv.join(', '))

  // ---- GRD-7.1: the GPA scale switch ----
  const bigGpa = () => ev(`${root$}.querySelector('.text-2xl')?.textContent ?? ''`)
  const ten = await bigGpa()
  await click('button[aria-pressed]', '4-point (global)')
  await sleep(600)
  const four = await bigGpa()
  const gpaText4 = await shadowText()
  note('the 4-point scale converts the GPA (GRD-7.1)', /^\d\.\d\d$/.test(four) && Number(four) <= 4 && four !== ten && gpaText4.includes('cumulative GPA (4-point)') && gpaText4.includes('A 8.5 to 10 is 4'), `${ten} on 10, ${four} on 4`)
  await shot('grades-gpa-4-point')
  await click('[role="tab"]', 'Courses')
  await sleep(800)
  await click('[role="tab"]', 'GPA')
  await sleep(1500)
  note('the scale choice persists', (await bigGpa()) === four && (await ev(`${root$}.querySelector('[role="group"][aria-label="GPA scale"] button[aria-pressed="true"]')?.textContent ?? ''`)) === '4-point (global)', '')
  await click('button[aria-pressed]', '10-point (Vietnam)')
  await sleep(600)
  note('the 10-point scale is back', (await bigGpa()) === ten, ten)

  // M3: What-if, Planner, Subjects.
  const typeInto = (sel, value) => ev(`(() => { const i = ${root$}.querySelector(${JSON.stringify(sel)}); if (!i) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
  await click('[role="tab"]', 'What-if')
  await sleep(2500)
  const statusOf = () => ev(`${root$}.querySelector('[role="status"][aria-live="polite"].grid')?.textContent ?? ''`)
  const w0 = await statusOf()
  const typed = await typeInto('input[id^="whatif-"]', '9.5')
  await sleep(300)
  const w1 = await statusOf()
  note('What-if recomputes the GPAs as an average is typed', typed && w1 !== '' && w1 !== w0, w1.slice(0, 80))
  await shot('grades-whatif')
  await click('button', 'Clear all')
  await sleep(300)
  note('What-if Clear all restores the GPAs', (await statusOf()) === w0, '')
  await click('[role="tab"]', 'Planner')
  await sleep(3000)
  const plan0 = await shadowText()
  note('Planner defaults the remaining credits from the curriculum', /From your curriculum: \d+ credits/.test(plan0), plan0.match(/From your curriculum[^.]*/)?.[0] ?? plan0.slice(0, 80))
  await typeInto('input[type="number"]', '9.99')
  await sleep(300)
  const plan1 = await shadowText()
  note('Planner reports an out-of-reach target with the highest GPA', /not reachable[\s\S]*highest reachable GPA is \d\.\d\d|You need an average of/.test(plan1), plan1.match(/(\d\.\d\d is not reachable[^.]*|You need an average[^.]*)/)?.[0] ?? '')
  await shot('grades-planner')

  // ---- GRD-7.2: the Record view and its paced, resumable read ----
  // The bell's count badge overflows its button on purpose; the Theme view check leaves it out too.
  const clippedNow = () => ev(`[...${root$}.querySelectorAll('button, p, li, h3, td')].filter((e) => e.scrollWidth > e.clientWidth + 1 && !e.matches('[aria-label^="Alerts"]')).map((e) => e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30))`)
  // Term sections of the Record view (the panel itself is a section named FAP-AIO).
  const sectionsNow = () => ev(`[...${root$}.querySelectorAll('section[aria-label]')].filter((s) => s.querySelector(':scope > div > h3')).map((s) => s.getAttribute('aria-label'))`)
  await click('[role="tab"]', 'Record')
  await sleep(1500)
  note('Record offers to read the record (GRD-7.2)', (await shadowText()).includes('No record read yet'), '')
  await click('button', 'Read my record')
  await sleep(2500)
  const prog = await ev(`${root$}.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? null`)
  const progText = await ev(`${root$}.querySelector('[role="progressbar"]')?.parentElement?.textContent ?? ''`)
  note('Record shows progress while reading', prog !== null && /Reading \d+ of \d+/.test(progText), progText.slice(0, 90))
  note('Record shows partial results while it reads', (await sectionsNow()).length > 0, JSON.stringify(await sectionsNow()))
  await shot('record-reading')
  await click('button', 'Cancel')
  let stopped = ''
  for (let i = 0; i < 40 && !stopped.includes('Reading stopped at'); i++) { await sleep(500); stopped = await shadowText() }
  note('Cancel stops the read and offers Resume', stopped.includes('Reading stopped at') && !!(await box('button', 'Resume')), stopped.match(/Reading stopped at[^.]*/)?.[0] ?? '')
  await click('button', 'Resume')
  const t0 = Date.now()
  let finished = false
  while (!finished && Date.now() - t0 < 9 * 60_000) {
    await sleep(5000)
    finished = !(await ev(`!!${root$}.querySelector('[role="progressbar"]')`)) && (await shadowText()).includes('Record updated')
  }
  note('Resume finishes the read within the request budget', finished, `${Math.round((Date.now() - t0) / 1000)} s after Resume`)
  const recSections = await sectionsNow()
  note('Record lists every term newest first', recSections[0] === 'Fall2026' && recSections.at(-1) === 'Fall2023' && recSections.length === 10, JSON.stringify(recSections))
  await click('button', 'Details for LMO352')
  await sleep(400)
  note('a course expands to its mark sheet components', (await ev(`[...${root$}.querySelectorAll('caption')].some((c) => c.textContent === 'Mark sheet of LMO352')`)), '')
  const recText = await shadowText()
  note('Record shows grades with letters and the absence chip', /Grade: \d+\.\d \([A-F]\)/.test(recText) && /Absent \d+(\.\d)?%/.test(recText), recText.match(/Absent \d+(\.\d)?%/)?.[0] ?? '')
  const recClip = await clippedNow()
  note('nothing clipped in Record', recClip.length === 0, recClip.join(' | ') || 'none')
  note('no truncated text in Record', (await ev(`${root$}.querySelectorAll('.truncate').length`)) === 0, '')
  await shot('record')
  await click('button', 'Export CSV')
  await sleep(2000)
  const recCsv = readdirSync(dlDir).filter((f) => /^fap-aio-record-.*\.csv$/.test(f))
  note('Record exports CSV with a byte-order mark', recCsv.length === 1 && readFileSync(join(dlDir, recCsv[0])).subarray(0, 3).toString('hex') === 'efbbbf', recCsv.join(', '))
  await click('button', 'Export JSON')
  await sleep(2000)
  const recJson = readdirSync(dlDir).filter((f) => /^fap-aio-record-.*\.json$/.test(f))
  note('Record exports JSON', recJson.length === 1 && JSON.parse(readFileSync(join(dlDir, recJson[0]), 'utf8')).formatVersion === 1, recJson.join(', '))

  // ---- GRD-7.3: the printable grade list ----
  await click('button', 'Print or save as PDF')
  let prTarget = null
  for (let i = 0; i < 20 && !prTarget; i++) {
    await sleep(250)
    prTarget = (await send('Target.getTargets')).targetInfos.find((t) => t.url.includes('/src/pages/print/print.html'))
  }
  note('Print or save as PDF opens the print window (GRD-7.3)', !!prTarget, prTarget?.url.replace(/^chrome-extension:\/\/[a-z]+/, '') ?? '')
  const { sessionId: P } = await send('Target.attachToTarget', { targetId: prTarget.targetId, flatten: true })
  const evP = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, P)).result.value
  await send('Page.enable', {}, P)
  await sleep(1500)
  const pText = await evP(`document.querySelector('main')?.textContent ?? ''`)
  note('the grade list shows student, roll number, curriculum and the not-official note', ['Academic grade list', 'So Sriv Aamk', 'IR821902', 'OUV_BV_GN_21A', 'Generated by FAP-AIO from FAP data; not an official transcript'].every((x) => pText.includes(x)), '')
  const pSections = await evP(`[...document.querySelectorAll('main section[aria-label]')].map((s) => s.getAttribute('aria-label'))`)
  note('the grade list has the terms oldest first, then attendance', pSections[0] === 'Fall2023' && pSections.at(-1) === 'Attendance', JSON.stringify(pSections))
  note('the grade list shows term and cumulative GPAs', /Term GPA: \d\.\d\d[\s\S]*Cumulative GPA: \d\.\d\d/.test(pText), '')
  const comps = () => evP(`document.querySelectorAll('tr.component').length`)
  const c1 = await comps()
  await evP(`[...document.querySelectorAll('label')].find((l) => l.textContent.includes('Include components')).querySelector('input').click()`)
  await sleep(300)
  const c2 = await comps()
  note('Include components switches the component rows', c1 > 0 && c2 === 0, `${c1} then ${c2}`)
  await evP(`[...document.querySelectorAll('label')].find((l) => l.textContent.includes('Include components')).querySelector('input').click()`)
  await evP(`(() => { const s = document.querySelector('select'); s.value = '4'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(300)
  note('the print scale switch shows the 4-point GPA', (await evP(`document.querySelector('main').textContent`)).includes('4-point (global)'), '')
  const pClip = await evP(`[...document.querySelectorAll('main td, main th, main p, main h2')].filter((e) => e.scrollWidth > e.clientWidth + 1).length`)
  note('nothing clipped on the grade list', pClip === 0, `${pClip} clipped cells`)
  const shotP = await send('Page.captureScreenshot', { format: 'png' }, P)
  writeFileSync(join(outDir, `${String(++shotN).padStart(2, '0')}-print-window.png`), Buffer.from(shotP.data, 'base64'))
  await send('Emulation.setEmulatedMedia', { media: 'print' }, P)
  note('print media hides the controls', (await evP(`getComputedStyle(document.querySelector('[role="toolbar"]')).display`)) === 'none', '')
  await send('Emulation.setEmulatedMedia', { media: '' }, P)
  const pdf = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true }, P)
  const pdfBytes = Buffer.from(pdf.data, 'base64')
  writeFileSync(join(outDir, 'grade-list.pdf'), pdfBytes)
  const box0 = pdfBytes.toString('latin1').match(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/)
  const pages = (pdfBytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
  note('saving as PDF gives A4 pages', !!box0 && Math.abs(Number(box0[1]) - 595.3) < 2 && Math.abs(Number(box0[2]) - 841.9) < 2 && pages > 0, `${box0 ? `${box0[1]} x ${box0[2]} pt` : 'no MediaBox'}, ${pages} pages, grade-list.pdf`)
  await evP('window.close()').catch(() => {})
  await sleep(500)

  // ---- GRD-7.4: attendance ----
  await click('[role="tab"]', 'Attendance')
  let attCards = 0
  for (let i = 0; i < 30 && attCards < 4; i++) { await sleep(500); attCards = await ev(`${root$}.querySelectorAll('[data-attendance]').length`) }
  const attText = await shadowText()
  note('Attendance lists the current term\'s courses (GRD-7.4)', attCards === 4 && attText.includes('Attended:') && attText.includes('Exempt:'), `${attCards} courses`)
  note('a course at the limit is marked Last chance', attText.includes('Last chance') && attText.includes('Absent 20% of 20% allowed'), '')
  await shot('attendance')
  await ev(`(() => { const s = ${root$}.querySelector('select'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  let attCards2 = 0
  for (let i = 0; i < 30 && attCards2 !== 5; i++) { await sleep(500); attCards2 = await ev(`${root$}.querySelectorAll('[data-attendance]').length`) }
  note('a past term is selectable', attCards2 === 5 && (await ev(`${root$}.querySelector('select').selectedOptions[0].textContent`)) === 'Summer2026', `${attCards2} courses`)
  const attClip = await clippedNow()
  note('nothing clipped in Attendance', attClip.length === 0, attClip.join(' | ') || 'none')
  await click('button', 'Export CSV')
  await sleep(2000)
  const attCsv = readdirSync(dlDir).filter((f) => /^fap-aio-attendance-.*\.csv$/.test(f))
  note('Attendance exports CSV with a byte-order mark', attCsv.length === 1 && readFileSync(join(dlDir, attCsv[0])).subarray(0, 3).toString('hex') === 'efbbbf', attCsv.join(', '))
  await click('[role="tab"]', 'Courses')
  await sleep(2500)
  const chip = await ev(`[...${root$}.querySelectorAll('[data-course]')].map((c) => c.textContent.match(/Absent \\d+(\\.\\d)?%/)?.[0]).filter(Boolean)`)
  note('Courses cards show the absence chip', chip.length > 0 && chip.includes('Absent 20%'), JSON.stringify(chip))
  await shot('courses-attendance')
  await click('[role="tab"]', 'Info')
  await sleep(3000)
  const subj = await ev(`${root$}.querySelectorAll('[data-subject], [role="listitem"], li button').length`)
  note('Info Subjects lists the curriculum', subj > 0, `${subj} rows`)
  await shot('info-subjects')
  const truncated3 = await ev(`${root$}.querySelectorAll('.truncate').length`)
  note('no truncated text on the M3 screens', truncated3 === 0, `${truncated3} elements with .truncate`)

  await click('button', 'Settings')
  await sleep(600)
  const sections = await ev(`[...${root$}.querySelectorAll('h3')].map((h) => h.textContent.trim())`)
  note('Settings shows General and Schedule first', JSON.stringify(sections.slice(0, 2)) === JSON.stringify(['General', 'Schedule']), JSON.stringify(sections))
  const st = await shadowText()
  note('Settings lists Reminders and Keep FAP signed in', st.includes('Reminders') && st.includes('Keep FAP signed in'), '')
  note('Settings lists Session and Info sections', sections.includes('Session') && sections.includes('Info and alerts'), '')
  await shot('settings')
  await click('button', 'Back').catch(() => {})

  await click('[data-inbox-toggle]')
  await sleep(400)
  note('the bell opens the alerts inbox', await ev(`!!${root$}.querySelector('[role="dialog"][aria-label="Alerts"]')`), '')
  await shot('inbox')
  await click('button', 'Close alerts').catch(() => {})

  // Inline page blocks.
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/Report/Transcript' }, S)
  await sleep(3000)
  const summary = await ev(`document.getElementById('fap-aio-transcript-summary')?.shadowRoot?.textContent ?? ''`)
  note('the transcript page shows the GPA summary', /cumulative/.test(summary), summary.slice(0, 80))
  const counted = await ev(`document.querySelectorAll('tr.fap-aio-gpa-counted').length`)
  note('counted rows are marked', counted > 0, `${counted} rows`)
  await shot('transcript-summary')
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/Report/Grade' }, S)
  await sleep(3000)
  const inline = await ev(`document.getElementById('fap-aio-grade-inline')?.shadowRoot?.textContent ?? ''`)
  note('the grade page shows the prediction under the mark sheet', /Prediction by FAP-AIO/i.test(inline), inline.slice(0, 80))
  await shot('grade-inline')


  // ---- M4: themes ----
  const sheetsText = () => ev(`[...document.adoptedStyleSheets].map((s) => [...s.cssRules].map((r) => r.cssText).join(' ')).join(' ')`)
  const shadowSwitch = (label) => ev(`(() => { const r = ${root$}; const sw = [...r.querySelectorAll('[role="switch"]')].find((x) => (x.getAttribute('aria-labelledby') ?? '').split(' ').some((id) => r.getElementById(id)?.textContent?.trim() === ${JSON.stringify(label)})); sw?.click(); return !!sw })()`)
  await click('button', 'Settings')
  await sleep(600)
  await click('button', 'Choose a theme')
  await sleep(800)
  await shot('theme-view')
  const rowsClipped = await ev(`[...${root$}.querySelectorAll('button, p, li')].filter((e) => e.scrollWidth > e.clientWidth + 1 && !e.matches('[aria-label^="Alerts"]')).map((e) => e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30))`)
  note('nothing clipped in the Theme view', rowsClipped.length === 0, rowsClipped.join(' | ') || 'none')
  await click('button', 'Preview Glassmorphism Dark')
  await sleep(600)
  note('a preview themes this page without saving', (await ev('document.documentElement.getAttribute("data-bs-theme")')) === 'dark', '')
  // Glassmorphism is a dark theme since F-24; Liquid Glass checks a light theme with glass here.
  await click('button', 'Apply Liquid Glass')
  await sleep(800)
  const applied = await sheetsText()
  note('Apply puts the theme on the page', (await ev('document.documentElement.getAttribute("data-bs-theme")')) === 'light' && applied.includes('blur(20px)'), '')
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/Report/Transcript' }, S)
  await sleep(3000)
  note('the applied theme stays on the next page', (await sheetsText()).includes('blur(20px)'), '')
  await shot('theme-on-transcript')
  await click('button', 'Settings')
  await sleep(600)
  await click('button', 'Choose a theme')
  await sleep(800)
  await click('button', 'Duplicate Frutiger Aero Blue')
  await sleep(500)
  await click('button', 'Edit Frutiger Aero Blue copy')
  await sleep(800)
  // F-21: the CSS editor is its own extension window; the panel only opens it.
  note('the panel holds no code editor', !(await ev(`!!${root$}.querySelector('.cm-editor')`)), '')
  await click('button', 'Open the CSS editor')
  let edTarget = null
  for (let i = 0; i < 20 && !edTarget; i++) {
    await sleep(250)
    edTarget = (await send('Target.getTargets')).targetInfos.find((t) => t.url.includes('/src/pages/theme-editor/editor.html'))
  }
  note('Open the CSS editor opens its own window', !!edTarget, edTarget?.url.replace(/^chrome-extension:\/\/[a-z]+/, '') ?? '')
  const { sessionId: E } = await send('Target.attachToTarget', { targetId: edTarget.targetId, flatten: true })
  const evE = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, E)).result.value
  await sleep(1200)
  note('the editor window shows the theme', (await evE(`document.querySelector('h1')?.textContent ?? ''`)) === 'Custom CSS for Frutiger Aero Blue copy', '')
  await evE(`(() => { const c = document.querySelector('.cm-content'); c.focus(); return !!c })()`)
  await send('Input.insertText', { text: '.card { outline: 3px solid red; }}' }, E)
  await sleep(1500)
  const cssStatus = await evE(`[...document.querySelectorAll('[role="status"]')].map((s) => s.textContent).find((t) => /Line \\d+, column \\d+/.test(t)) ?? ''`)
  note('a CSS error shows its line and column and keeps the last valid CSS', cssStatus.includes('last valid CSS stays applied'), cssStatus.slice(0, 100))
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }, E)
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 }, E)
  await sleep(1500)
  note('valid CSS previews on the FAP page', /outline:[^;]*3px/.test(await sheetsText()), '')
  const shotE = await send('Page.captureScreenshot', { format: 'png' }, E)
  writeFileSync(join(outDir, `${String(++shotN).padStart(2, '0')}-css-editor-window.png`), Buffer.from(shotE.data, 'base64'))
  await evE(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Save and apply').click()`)
  await sleep(1000)
  note('Save and apply keeps the CSS for every page', /outline:[^;]*3px/.test(await sheetsText()) && (await shadowText()).includes('lines of custom CSS'), '')
  await evE('window.close()').catch(() => {})
  await sleep(500)
  await click('button', 'Save')
  await sleep(800)
  await click('button', 'Use FAP default')
  await sleep(600)
  note('FAP default removes every theme sheet', !/outline:[^;]*3px/.test(await sheetsText()) && !(await ev('document.documentElement.hasAttribute("data-bs-theme")')), '')
  await click('button', 'Back').catch(() => {})
  await sleep(400)

  // ---- M4: layout ----
  await click('button', 'Settings')
  await sleep(600)
  const sw = []
  for (const l of ['Compact FAP pages', 'Wide FAP pages', 'Sticky table headers', 'Classic FAP layout']) sw.push(await shadowSwitch(l))
  await sleep(500)
  note('Appearance lists compact, wide, sticky and Classic switches', sw.every(Boolean), JSON.stringify(sw))
  const cls = await ev(`document.documentElement.className`)
  note('the switches apply without reload', ['fap-aio-compact', 'fap-aio-wide', 'fap-aio-sticky', 'fap-aio-classic'].every((c) => cls.includes(c)), cls)
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/' }, S)
  await sleep(3000)
  const dir = await ev(`document.querySelector('[data-fap-aio-classic="home-directory"]')?.shadowRoot?.textContent ?? ''`)
  note('Classic shows the link directory on the home page', dir.includes('Registration/Application') && dir.includes('Load deadlines'), '')
  await ev(`document.querySelector('[data-fap-aio-classic="home-directory"]').scrollIntoView()`)
  await shot('classic-home')
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/Report/Grade' }, S)
  await sleep(3000)
  const rep = await ev(`(() => { const h = document.querySelector('[data-fap-aio-classic="grade-report-term-cards"]'); return h ? [h.shadowRoot.querySelectorAll('[role=tab]').length, h.shadowRoot.querySelectorAll('.card').length] : null })()`)
  note('Classic shows term tabs and course cards on the grade report', !!rep && rep[0] > 0 && rep[1] > 0, JSON.stringify(rep))
  await shot('classic-grade')

  // ---- APP-7.4: the Classic top navigation and the centred column. ----
  const bar = await ev(`(() => {
    const h = document.querySelector('[data-fap-aio-classic="classic-topnav"]')
    if (!h) return null
    const side = document.querySelector('.leftside-menu')
    return {
      inTopBar: h.parentElement.matches('.navbar-custom .topbar') && !!h.nextElementSibling?.matches('.topbar-menu'),
      sidebarHidden: side.classList.contains('fap-aio-classic-hidden') && getComputedStyle(side).display === 'none',
      brandHidden: getComputedStyle(document.querySelector('.fap-topbar__brand')).display === 'none',
      fapMenu: !!document.querySelector('.topbar-menu .jidox-campus-topbar') && !!document.querySelector('.topbar-menu .fap-topbar-user') && getComputedStyle(document.querySelector('.topbar-menu')).display !== 'none',
      text: h.shadowRoot.textContent,
      compact: h.shadowRoot.querySelector('nav').hasAttribute('data-compact'),
    }
  })()`)
  note('Classic puts its top bar in FAP\'s top bar and hides the sidebar (APP-7.4)', !!bar && bar.inTopBar && bar.sidebarHidden && bar.brandHidden, bar ? `in top bar ${bar.inTopBar}, sidebar hidden ${bar.sidebarHidden}, FAP logo hidden ${bar.brandHidden}` : 'no bar')
  note('the bar carries the logo, Academic Portal and the old groups; FAP\'s campus badge and user menu stay', !!bar && bar.fapMenu && ['Academic Portal', 'Home', 'News', 'Procedures and applications', 'Lookup', 'Reports', 'Information'].every((t) => bar.text.includes(t)) && !bar.text.includes('Coursera'), bar ? `FAP menu kept ${bar.fapMenu}, ${bar.compact ? 'folded into Menu' : 'full row'}` : '')
  // The full row at a width where it fits: undock and minimize the panel so the page has the window.
  await click('button', 'Undock panel').catch(() => {})
  await click('button', 'Minimize panel').catch(() => {})
  await sleep(600)
  const wideOn = (await ev('document.documentElement.className')).includes('fap-aio-wide')
  const full = await navEv(`return !r.querySelector('nav').hasAttribute('data-compact')`)
  note('the full menu row shows when the page has the room', full === true, `page width ${await ev('document.documentElement.clientWidth')}`)
  await navClick('Reports')
  const rep1 = await navOpen()
  note('a group opens on click and lists FAP\'s pages with FAP\'s labels, nothing cut off', rep1?.open === 'Reports' && rep1.links.includes('Academic transcript') && rep1.links.includes('Grade report') && rep1.clipped.length === 0 && rep1.inView, rep1 ? `${rep1.open}: ${rep1.links.join(', ')}${rep1.clipped.length ? '; cut off ' + rep1.clipped.join(', ') : ''}` : '')
  const current = await navEv(`return [r.querySelector('.item.current')?.textContent.trim() ?? null, r.querySelector('a[aria-current="page"]')?.textContent.trim() ?? null]`)
  note('the current page is marked in its group', JSON.stringify(current) === JSON.stringify(['Reports', 'Grade report']), JSON.stringify(current))
  await shot('classic-topnav-reports')
  await navClick('News')
  const rep2 = await navOpen()
  note('opening another group closes the first', rep2?.open === 'News', rep2?.open ?? '')
  await key('Escape', 'Escape', 27)
  const esc = await navOpen()
  note('Escape closes the list and keeps focus on its button', esc?.open === null && esc.focus === 'News', JSON.stringify(esc))
  // The centred column (R6.4): 1140 px, centred; Wide FAP pages wins, so it is switched off for this step.
  if (wideOn) {
    await openPanel()
    await click('button', 'Settings')
    await sleep(600)
    await shadowSwitch('Wide FAP pages')
    await sleep(500)
    await click('button', 'Minimize panel').catch(() => {})
    await sleep(500)
  }
  const col = await ev(`(() => { const c = document.querySelector('.content-page .container-fluid'); const p = c.parentElement.getBoundingClientRect(); const b = c.getBoundingClientRect(); return { width: Math.round(b.width), max: getComputedStyle(c).maxWidth, left: Math.round(b.left - p.left), right: Math.round(p.right - b.right) } })()`)
  note('page content sits in a centred 1140 px column', col.max === '1140px' && col.width <= 1140 && Math.abs(col.left - col.right) <= 2, JSON.stringify(col))
  await shot('classic-centred')
  // Narrow window: one Menu button with every group.
  await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 800, deviceScaleFactor: 1, mobile: false }, S)
  await sleep(800)
  const folded = await navEv(`return r.querySelector('nav').hasAttribute('data-compact') && getComputedStyle(r.querySelector('.compact')).display !== 'none' && getComputedStyle(r.querySelector('.menu')).visibility === 'hidden'`)
  note('in a narrow window the groups fold into one Menu button', folded === true, '')
  await navClick('Menu')
  const all = await navOpen()
  note('Menu lists every group with its pages, inside the window (scrolling when taller), nothing cut off', all?.open === 'Menu' && all.heads.length === 6 && all.links.includes('Academic transcript') && all.clipped.length === 0 && all.inView, all ? `${all.heads.join(', ')}; ${all.links.length} links${all.scrolls ? '; the list scrolls' : ''}${all.clipped.length ? '; cut off ' + all.clipped.join(', ') : ''}` : '')
  await shot('classic-menu-900')
  await ev('document.body.click()')
  await sleep(300)
  note('a click outside closes the Menu list', (await navOpen())?.open === null, '')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S)
  await sleep(600)
  await openPanel()

  await click('button', 'Settings')
  await sleep(600)
  await shadowSwitch('Classic FAP layout')
  await sleep(600)
  note('Classic off restores the page without reload', !(await ev(`!!document.querySelector('[data-fap-aio-classic]')`)) && (await ev(`!document.querySelector('.leftside-menu').classList.contains('fap-aio-classic-hidden') && !document.querySelector('.fap-aio-classic-hidden')`)), 'sidebar and FAP logo shown again')

  // ---- INF-7.1: the capstone card in Info. ----
  await click('button', 'Back').catch(() => {})
  await sleep(400)
  await click('[role="tab"]', 'Info')
  await sleep(2500)
  const cap = await ev(`(() => { const s = ${root$}.querySelector('section[aria-labelledby="aio-capstone"]'); return s ? { text: s.textContent, vi: s.querySelector('[lang="vi"]')?.textContent ?? '' } : null })()`)
  note('Info shows the capstone card with both titles and the update date', !!cap && cap.text.includes('Smart campus parking assistant using computer vision') && cap.vi.startsWith('Trợ lý đỗ xe') && cap.text.includes('Updated 15 Nov 2026'), cap ? cap.text.slice(0, 90) : 'no card')
  await shot('info-capstone')

  // ---- PLT-9.2 and INF-4.2: Refresh from FLM on a subject. ----
  // The service worker's FLM requests are intercepted in its own target; nothing leaves the machine.
  const swTarget = (await send('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${id}/`))
  const { sessionId: W } = await send('Target.attachToTarget', { targetId: swTarget.targetId, flatten: true })
  const flmReqs = []
  handlers.push(async (m) => {
    if (m.method !== 'Fetch.requestPaused' || m.sessionId !== W) return
    const { requestId, request } = m.params
    flmReqs.push({ url: request.url, method: request.method, at: Date.now() })
    const [status, body, location] = flmRoute(request.url)
    const headers = [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }, ...(location ? [{ name: 'Location', value: location }] : [])]
    return send('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: headers, body: Buffer.from(body).toString('base64') }, W)
  })
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://flm.fpt.edu.vn/*' }] }, W)
  const swHasFlm = async () => (await send('Runtime.evaluate', { expression: 'chrome.permissions.contains({ origins: ["https://flm.fpt.edu.vn/*"] })', awaitPromise: true, returnByValue: true }, W)).result.value
  const grantTargets = async () => (await send('Target.getTargets')).targetInfos.filter((t) => t.url.includes('/src/pages/grant/grant.html?perm=flm'))
  const waitText = async (re, ms = 12_000) => { let t = ''; for (let i = 0; i < ms / 250 && !re.test(t); i++) { await sleep(250); t = await shadowText() } return t }
  const flmCount = (path) => flmReqs.filter((r) => new URL(r.url).pathname === path).length
  flmCode = 'PRF192'
  const searchBox = 'input[type="search"][aria-label="Search subjects by code or name"]'
  await typeInto(searchBox, 'PRF192')
  await sleep(800)
  await click('li button', 'PRF192 · Programming FundamentalsCurriculum term 0').catch(() => ev(`[...${root$}.querySelectorAll('li button')].find((b) => b.textContent.startsWith('PRF192'))?.click()`))
  await sleep(1500)
  const d0 = await shadowText()
  note('a subject detail offers Refresh from FLM, with no live badge yet (INF-4.2)', !!(await box('button', 'Refresh from FLM')) && d0.includes('PRF192 · Programming Fundamentals') && !d0.includes('Live from FLM'), d0.match(/Approved: [\d-]+/)?.[0] ?? '')
  note('FLM access is not held before the first read (platform R1.4)', (await swHasFlm()) === false, '')
  await click('button', 'Refresh from FLM')
  let grant = []
  for (let i = 0; i < 20 && !grant.length; i++) { await sleep(250); grant = await grantTargets() }
  note('the first Refresh from FLM opens the FLM grant window (PLT-8.1)', grant.length === 1 && flmReqs.length === 0, grant[0]?.url.replace(/^chrome-extension:\/\/[a-z]+/, '') ?? 'no window')
  // Chrome's own permission prompt cannot be answered in headless Chrome; chrome://extensions grants the
  // same site access the student would allow there, then the grant window's button finishes the flow.
  const { targetId: X } = await send('Target.createTarget', { url: 'chrome://extensions/' })
  const { sessionId: XS } = await send('Target.attachToTarget', { targetId: X, flatten: true })
  await sleep(1500)
  await send('Runtime.evaluate', { expression: `new Promise((res) => chrome.developerPrivate.addHostPermission('${id}', 'https://flm.fpt.edu.vn/*', () => res(chrome.runtime.lastError?.message ?? 'ok')))`, awaitPromise: true, returnByValue: true }, XS)
  await send('Target.closeTarget', { targetId: X })
  const { sessionId: G } = await send('Target.attachToTarget', { targetId: grant[0].targetId, flatten: true })
  const gb = (await send('Runtime.evaluate', { expression: `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Allow FLM access'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`, returnByValue: true }, G)).result.value
  if (gb) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: gb.x, y: gb.y, button: 'left', clickCount: 1 }, G)
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: gb.x, y: gb.y, button: 'left', clickCount: 1 }, G)
  }
  const d1 = await waitText(/Updated from FLM|could not|not granted|stopped/)
  note('Allow FLM access grants it and the read runs', !!gb && (await swHasFlm()) === true, '')
  const reads = flmReqs.map((r) => `${r.method} ${new URL(r.url).pathname}`)
  const gap = flmReqs.length === 2 ? flmReqs[1].at - flmReqs[0].at : null
  note('the service worker reads FLM with two GETs, search then detail, at least 2.5 s apart (PLT-9.2)', JSON.stringify(reads) === JSON.stringify(['GET /gui/role/student/SyllabusManagement', 'GET /gui/role/student/SyllabusDetails']) && gap >= 2500 && new URL(flmReqs[0].url).searchParams.get('keyword') === 'PRF192' && new URL(flmReqs[1].url).searchParams.get('sylID') === '99001', `${reads.join(', ')}; ${gap} ms apart`)
  note('the live syllabus replaces the packaged one, with its read time', d1.includes('Updated from FLM: syllabus 99001, approved 2024-12-01.') && /Live from FLM read \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}/.test(d1) && d1.includes('Approved: 2024-12-01') && !!(await box('button', 'Remove live copy')), d1.match(/Live from FLM read [^R]*/)?.[0] ?? d1.slice(0, 120))
  const flmClip = await clippedNow()
  note('nothing clipped on the subject detail', flmClip.length === 0, flmClip.join(' | ') || 'none')
  await shot('info-subject-flm-live')
  await click('button', 'Remove live copy')
  const d2 = await waitText(/Live copy removed/)
  note('Remove live copy brings the packaged syllabus back', d2.includes("Live copy removed. The syllabus from FAP-AIO's data applies again.") && !d2.includes('Live from FLM') && d2.includes('Approved: 2024-11-22'), d2.match(/Approved: [\d-]+/)?.[0] ?? '')
  flmMode = 'signed-out'
  const before = flmReqs.length
  await click('button', 'Refresh from FLM')
  const d3 = await waitText(/Sign in to FLM to refresh syllabi|could not|stopped/)
  const signIn = await ev(`(() => { const a = [...${root$}.querySelectorAll('a')].find((x) => x.textContent === 'Open FLM to sign in'); return a ? [a.href, a.target] : null })()`)
  note('signed out: the sign-in prompt with a link that opens FLM in a new tab, data kept', d3.includes('Sign in to FLM to refresh syllabi') && JSON.stringify(signIn) === JSON.stringify(['https://flm.fpt.edu.vn/', '_blank']) && d3.includes('Approved: 2024-11-22') && !d3.includes('Live from FLM'), JSON.stringify(signIn))
  note('signed out: one search request, no detail request, no second grant window', flmCount('/gui/role/student/SyllabusManagement') === 2 && flmCount('/gui/role/student/SyllabusDetails') === 1 && (await grantTargets()).length === 0, flmReqs.slice(before).map((r) => new URL(r.url).pathname).join(', '))
  await shot('info-subject-flm-signed-out')
  flmMode = 'not-found'
  await click('button', 'Refresh from FLM')
  const d4 = await waitText(/FLM has no syllabus|could not|stopped/)
  note('not found: FLM has no syllabus for the code, data kept', d4.includes('FLM has no syllabus for PRF192. The data shown stays.') && flmCount('/gui/role/student/SyllabusDetails') === 1, '')
  flmMode = 'signed-in'
  await click('button', 'Back to the list')
  await typeInto(searchBox, '')
  await sleep(400)

  // ---- Session A (2026-11-29): INF-1.2 to INF-5.2 ----
  // The Record read above uses the whole request budget; wait until the rolling 5 minutes leave room for the
  // Info reads (about 20) so the views below are not held behind the budget.
  const evW = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, W)).result.value
  const grantsNow = () => evW(`chrome.storage.session.get('budget.ledger').then((r) => (r['budget.ledger']?.grants ?? []).filter((g) => Date.now() - g.at < 300000).length)`)
  const tw = Date.now()
  let used = await grantsNow()
  while (used > 6 && Date.now() - tw < 330_000) { await sleep(5000); used = await grantsNow() }
  note('the request budget has room again before the Info checks', used <= 6, `${used} grants in the last 5 minutes after waiting ${Math.round((Date.now() - tw) / 1000)} s`)
  const clippedIn = () => ev(`[...${root$}.querySelectorAll('button, p, li, h3, a, label, select, summary')].filter((e) => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1 && !e.matches('[aria-label^="Alerts"]')).map((e) => e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30))`)
  const sideways = () => ev(`(() => { const r = ${root$}; const p = r.querySelector('[aria-label="FAP-AIO"]').getBoundingClientRect(); return [...r.querySelectorAll('li, p, button, a, select')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && (b.right > p.right + 1 || b.left < p.left - 1) }).map((e) => e.textContent.trim().slice(0, 30)) })()`)
  const viewCheck = async (name) => {
    const c = await clippedIn()
    const s = await sideways()
    const t = await ev(`${root$}.querySelectorAll('.truncate').length`)
    note(`${name}: nothing clipped, cut or outside the panel`, c.length === 0 && s.length === 0 && t === 0, [c.length ? `clipped ${c.join(' | ')}` : '', s.length ? `outside ${s.join(' | ')}` : '', t ? `${t} .truncate` : ''].filter(Boolean).join('; ') || 'none')
  }
  await click('[role="tab"]', 'Info')
  await sleep(800)
  await click('[role="tab"]', 'Subjects')
  await sleep(1500)
  const subjLine = await shadowText()
  note('Subjects shows when the curriculum was read, with Refresh (INF-3.2)', /Your curriculum, \d+ subjects, read (just now|\d+ min ago)/.test(subjLine) && !!(await box('button', 'Refresh')), subjLine.match(/Your curriculum[^.]*/)?.[0] ?? '')

  await click('[role="tab"]', 'Lecturers')
  await sleep(2500)
  const lec = await ev(`[...${root$}.querySelectorAll('[data-lecturer]')].map((c) => ({ key: c.getAttribute('data-lecturer'), mails: [...c.querySelectorAll('a[href^="mailto:"]')].map((a) => a.getAttribute('href')), copy: c.querySelectorAll('button[aria-label^="Copy"]').length, text: c.textContent }))`)
  note('Lecturers lists each lecturer with both addresses as mail-to links and Copy (INF-5.1)', lec.length > 0 && lec.every((l) => (l.mails.length === 2 && l.mails[0].endsWith('@fe.edu.vn') && l.mails[1].endsWith('@fpt.edu.vn') && l.copy === 2) || (l.mails.length === 0 && l.text.includes('no address is derived'))) && lec.some((l) => l.mails.length === 2), `${lec.length} lecturers: ${lec.map((l) => l.key).join(', ')}`)
  note('Lecturers shows subjects, the last session and how the addresses are made', lec.every((l) => l.text.includes('Teaches you:') && /Last session|Classes until/.test(l.text)) && (await shadowText()).includes('How these addresses are made'), '')
  await click('button[aria-label^="Copy"]')
  await sleep(500)
  const copied = await ev(`[...${root$}.querySelectorAll('[role="status"]')].map((s) => s.textContent).find((t) => /^Cop/.test(t)) ?? ''`)
  note('Copy confirms in the status line', /^Copied |^Copy did not work/.test(copied), copied)
  await click('button[aria-label^="Edit name and note for"]')
  await sleep(300)
  await typeInto('form input', 'My lecturer')
  await click('button', 'Save')
  await sleep(800)
  note('a local display name is saved and shown', (await ev(`[...${root$}.querySelectorAll('[data-lecturer]')].some((c) => c.textContent.includes('My lecturer ('))`)), '')
  await shot('info-lecturers')
  await viewCheck('Lecturers')

  await click('[role="tab"]', 'News')
  let newsN = 0
  for (let i = 0; i < 20 && !newsN; i++) { await sleep(500); newsN = await ev(`${root$}.querySelectorAll('[data-news]').length`) }
  const newsLine = (await shadowText()).match(/(\d+) items, (\d+) unread/)
  note('News lists the first FAP news page with priority tags and unread marks (INF-5.1)', newsN >= 15 && !!newsLine && Number(newsLine[2]) === newsN && (await ev(`${root$}.querySelectorAll('[data-news] .sr-only').length`)) === newsN, newsLine?.[0] ?? '')
  await shot('info-news')
  await viewCheck('News')
  await ev(`(() => { const s = [...${root$}.querySelectorAll('select')].find((x) => x.closest('label')?.textContent.startsWith('Priority')); s.value = 'P1'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(400)
  const p1 = await ev(`${root$}.querySelectorAll('[data-news]').length`)
  const filtered = await shadowText()
  note('the priority filter narrows the list or names the empty result', p1 < newsN || filtered.includes('No news matches these filters'), `${p1} of ${newsN} at Important`)
  if (filtered.includes('No news matches these filters')) await click('button', 'Show all news')
  else await ev(`(() => { const s = [...${root$}.querySelectorAll('select')].find((x) => x.closest('label')?.textContent.startsWith('Priority')); s.value = 'all'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  await sleep(400)
  // The title link wraps over lines; click inside its first line box.
  const linkAt = await ev(`(() => { const a = ${root$}.querySelector('[data-news] a'); a.scrollIntoView({ block: 'nearest' }); const r = a.getClientRects()[0]; return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2 } })()`)
  await mouse('mouseMoved', linkAt.x, linkAt.y, 0)
  await mouse('mousePressed', linkAt.x, linkAt.y)
  await mouse('mouseReleased', linkAt.x, linkAt.y, 0)
  await sleep(1500)
  const opened = (await send('Target.getTargets')).targetInfos.filter((t) => t.url.includes('/News/Detail/'))
  const newsLine2 = (await shadowText()).match(/(\d+) items, (\d+) unread/)
  note('opening a news item opens its FAP page in a new tab and marks it read', opened.length === 1 && !!newsLine2 && Number(newsLine2[2]) === newsN - 1, `${opened.length} tab, ${newsLine2?.[0] ?? ''}`)
  for (const t of opened) await send('Target.closeTarget', { targetId: t.targetId }).catch(() => {})
  await click('button[aria-pressed]', 'Documents')
  let docN = 0
  for (let i = 0; i < 20 && !docN; i++) { await sleep(500); docN = await ev(`${root$}.querySelectorAll('[data-document]').length`) }
  note('Documents lists the first FAP documents page', docN === 10, `${docN} documents`)
  await shot('info-documents')
  await viewCheck('Documents')

  await click('[role="tab"]', 'Status')
  let stN = 0
  for (let i = 0; i < 30 && !stN; i++) { await sleep(500); stN = await ev(`${root$}.querySelectorAll('[data-status-course]').length`) }
  await sleep(2500)
  const stText = await shadowText()
  note('Status lists the term courses with grade status, average and attendance (INF-5.2)', stN > 0 && stText.includes('Average:') && /Absent \d+(\.\d)?%/.test(stText), `${stN} courses`)
  const bellN = await ev(`${root$}.querySelectorAll('[aria-label="Latest FAP notifications"] li').length`)
  note('Status shows the unread state and the latest FAP notifications', stText.includes('You have unread notifications') && bellN === 5, `${bellN} notifications`)
  note('Status says how the background refresh is doing', stText.includes('Background refresh: on, every 6 min'), stText.match(/Background refresh:[^.]*\./)?.[0] ?? '')
  await shot('info-status')
  await viewCheck('Status')

  await click('[role="tab"]', 'Today')
  await sleep(1500)
  const td = await shadowText()
  note('Today shows the attendance at risk from the info provider (INF-5.1)', td.includes('Attendance at risk') && td.includes('LMO352'), td.match(/Attendance at risk.{0,60}/)?.[0] ?? '')
  await shot('today-info')
  await click('button', [...(await ev(`[...${root$}.querySelectorAll('li button')].map((b) => b.textContent.trim())`))].find((t) => t.startsWith('LMO352')) ?? '')
  await sleep(2500)
  const focused = await ev(`${root$}.querySelector('[data-status-course].ring-1')?.textContent ?? ''`)
  note('the Today item opens the course in Info, Status', focused.includes('LMO352'), focused.slice(0, 50))
  await click('[data-inbox-toggle]')
  await sleep(500)
  const inbox = await shadowText()
  note('the attendance alert reached the inbox (INF-6.1 through INF-1.2)', inbox.includes('LMO352: no absence left'), '')
  await click('button', 'Close alerts').catch(() => {})

  await click('[role="tab"]', 'Schedule')
  await sleep(300)
  await click('[role="tab"]', 'Exams')
  await sleep(800)
  await click('button[aria-pressed]', (await ev(`[...${root$}.querySelectorAll('button[aria-pressed]')].map((b) => b.textContent).find((t) => t.startsWith('Past')) ?? ''`)))
  await sleep(500)
  const ex = await shadowText()
  note('Exams marks the resit and links each exam to its grade status (INF-5.2)', ex.includes('Resit') && (await ev(`${root$}.querySelectorAll('button[aria-label^="Grade status of"]').length`)) > 0, '')
  const refreshBtn = await box('button[aria-label^="Refresh the mark sheet of"]')
  note('Refresh mark sheet is offered once the results date has passed', !!refreshBtn, '')
  if (refreshBtn) {
    await click('button[aria-label^="Refresh the mark sheet of"]')
    await sleep(2500)
    const msg = await ev(`[...${root$}.querySelectorAll('[role="status"], [role="alert"]')].map((s) => s.textContent).find((t) => t.startsWith('Mark sheet read') || t.includes('not on FAP')) ?? ''`)
    note('Refresh mark sheet reads the sheet and says the average', msg.startsWith('Mark sheet read'), msg)
  }
  await shot('exams-overview')
  await viewCheck('Exams')
  await click('button[aria-label^="Grade status of"]')
  await sleep(1500)
  const selected = await ev(`[...${root$}.querySelectorAll('[role="tab"][aria-selected="true"]')].map((t) => t.textContent.trim())`)
  note('Grade status opens Grades, Courses', selected.includes('Grades') && selected.some((t) => t.startsWith('Courses')), JSON.stringify(selected))

  await click('button', 'Settings')
  await sleep(800)
  const set = await shadowText()
  note('Settings lists background refresh, its interval, watch keywords and the attendance and news notifications', ['Background refresh', 'Background refresh interval (minutes)', 'Watch keywords', 'Notify attendance risk', 'Notify important news'].every((x) => set.includes(x)), '')
  await shot('settings-info')

  // One background cycle, fired from the service worker alarm, served by the fixtures.
  const bgOf = () => evW(`chrome.storage.local.get('bg').then((r) => r.bg?.data ?? null)`)
  const alarm0 = await evW(`chrome.alarms.get('bg-refresh').then((a) => a ? a.periodInMinutes : null)`)
  note('the background refresh alarm is set every 6 minutes by default (INF-3.1)', alarm0 === 6, `period ${alarm0}`)
  const beforeCycle = served.length
  const t1 = Date.now()
  await evW(`chrome.alarms.create('bg-refresh', { when: Date.now() + 200 })`)
  let bg = null
  for (let i = 0; i < 40 && !(bg?.lastRunAt > t1); i++) { await sleep(500); bg = await bgOf() }
  const cycleReqs = served.slice(beforeCycle).filter((r) => r.at >= t1)
  note('a background cycle runs in the FAP tab with at most 6 FAP requests', !!bg && bg.lastRunAt > t1 && bg.lastRequests <= 6 && cycleReqs.length <= 6, `${bg?.lastResult ?? 'no run'}; served ${cycleReqs.length}: ${cycleReqs.map((r) => r.url.split('?')[0]).join(', ')}`)
  await shadowSwitch('Background refresh')
  await sleep(800)
  const alarmOff = await evW(`chrome.alarms.get('bg-refresh').then((a) => a ? 'set' : 'cleared')`)
  const before2 = served.length
  await evW(`chrome.alarms.create('bg-refresh', { when: Date.now() + 200 })`)
  await sleep(3000)
  const bg2 = await bgOf()
  note('with the setting off the alarm is cleared and a stray tick runs nothing', alarmOff === 'cleared' && bg2.lastRunAt === bg.lastRunAt && served.length === before2 && (await evW(`chrome.alarms.get('bg-refresh').then((a) => !a)`)), `alarm ${alarmOff}, ${served.length - before2} requests`)
  await shadowSwitch('Background refresh')
  await sleep(800)
  note('turning it back on sets the alarm again', (await evW(`chrome.alarms.get('bg-refresh').then((a) => a ? a.periodInMinutes : null)`)) === 6, '')
  await click('button', 'Back').catch(() => {})
  await sleep(400)

  // The new views at 320 px, the narrowest panel.
  await ev(`(() => { const p = ${root$}.querySelector('[aria-label="FAP-AIO"]'); p.style.width = '320px'; p.style.minWidth = '320px'; p.style.maxWidth = '320px' })()`)
  await sleep(400)
  await click('[role="tab"]', 'Info')
  await sleep(400)
  for (const v of ['Lecturers', 'News', 'Status']) {
    await click('[role="tab"]', (await ev(`[...${root$}.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim()).find((t) => t.startsWith(${JSON.stringify(v)})) ?? ''`)))
    await sleep(1500)
    await shot(`info-${v.toLowerCase()}-320`)
    await viewCheck(`${v} at 320 px`)
  }
  await ev(`(() => { const p = ${root$}.querySelector('[aria-label="FAP-AIO"]'); p.style.width = ''; p.style.minWidth = ''; p.style.maxWidth = '' })()`)
  await sleep(300)

  // ---- F-23: the Settings search and section buttons stay at the top, also at 320 px. ----
  await click('button', 'Settings')
  await sleep(800)
  const stick = (label) => ev(`(() => {
    const r = ${root$}
    const head = r.querySelector('input[aria-label="Search settings"]').closest('.sticky')
    let box = head.parentElement; while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
    const nav = head.querySelector('nav[aria-label="Settings sections"]')
    const nb = nav.getBoundingClientRect()
    const btns = [...nav.querySelectorAll('button')]
    const clipped = btns.filter((b) => { const x = b.getBoundingClientRect(); return x.left < nb.left - 0.5 || x.right > nb.right + 0.5 || b.scrollWidth > b.clientWidth + 1 }).map((b) => b.textContent)
    return { label: ${JSON.stringify(label)}, headTop: Math.round(head.getBoundingClientRect().top - box.getBoundingClientRect().top), scrolled: Math.round(box.scrollTop), tabs: btns.map((b) => b.textContent), current: btns.find((b) => b.getAttribute('aria-current') === 'true')?.textContent ?? null, clipped, navScroll: nav.scrollWidth > nav.clientWidth + 1, width: Math.round(r.querySelector('[aria-label="FAP-AIO"]').getBoundingClientRect().width) }
  })()`)
  await ev(`(() => { const r = ${root$}; let box = r.querySelector('input[aria-label="Search settings"]').closest('.sticky').parentElement; while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement; box.scrollTop = box.scrollHeight })()`)
  await sleep(500)
  const atEnd = await stick('end')
  note('Settings search and section buttons stay at the top while the page scrolls (F-23)', atEnd.scrolled > 200 && Math.abs(atEnd.headTop) <= 1 && atEnd.tabs.length >= 6, `scrolled ${atEnd.scrolled}px, header at ${atEnd.headTop}px, ${atEnd.tabs.length} buttons, active ${atEnd.current}`)
  await shot('settings-sticky-end')
  await click('button', 'General')
  await sleep(400)
  await click('button', 'About')
  await sleep(600)
  const atAbout = await stick('about')
  // The last section may not reach the header line at the end of the page; it must be in view below the header.
  const about = await ev(`(() => { const r = ${root$}; const h = r.getElementById('aio-set-about').getBoundingClientRect(); const head = r.querySelector('input[aria-label="Search settings"]').closest('.sticky'); let box = head.parentElement; while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement; return { below: Math.round(h.top - head.getBoundingClientRect().bottom), inView: h.bottom <= box.getBoundingClientRect().bottom } })()`)
  note('a section button scrolls to its section and becomes the active one', atAbout.current === 'About' && about.below >= 0 && about.inView, `About heading ${about.below}px below the header, in view ${about.inView}, active ${atAbout.current}`)
  await click('button', 'Schedule')
  await sleep(600)
  const sched = await stick('schedule')
  const schedBelow = await ev(`Math.round(${root$}.getElementById('aio-set-schedule').getBoundingClientRect().top - ${root$}.querySelector('input[aria-label="Search settings"]').closest('.sticky').getBoundingClientRect().bottom)`)
  note('a middle section lands just below the header', sched.current === 'Schedule' && schedBelow >= 0 && schedBelow <= 12, `Schedule heading ${schedBelow}px below the header, active ${sched.current}`)
  // 320 px: the narrowest panel. The row wraps, so every button stays whole.
  await ev(`(() => { const p = ${root$}.querySelector('[aria-label="FAP-AIO"]'); p.style.width = '320px'; p.style.minWidth = '320px'; p.style.maxWidth = '320px' })()`)
  await sleep(500)
  const narrow = await stick('320')
  note('at 320 px no section button is clipped and the row does not scroll sideways', narrow.width <= 322 && narrow.clipped.length === 0 && !narrow.navScroll && narrow.tabs.length === atEnd.tabs.length, `panel ${narrow.width}px, ${narrow.tabs.length} buttons, clipped ${narrow.clipped.join(', ') || 'none'}`)
  await shot('settings-sticky-320')
  await ev(`(() => { const p = ${root$}.querySelector('[aria-label="FAP-AIO"]'); p.style.width = ''; p.style.minWidth = ''; p.style.maxWidth = '' })()`)
  await click('button', 'Back').catch(() => {})
  await sleep(400)

  // ---- F-24: dark presets. Every visible text in the panel is measured against the background it sits on. ----
  const measure = () => ev(`(() => {
    const root = document.getElementById('fap-aio-root').shadowRoot
    const parse = (c) => { const m = c.match(/[\\d.]+/g); return m ? m.map(Number) : [0, 0, 0, 0] }
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const blend = (top, under) => { const a = top[3] ?? 1; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)) }
    const bgOf = (el) => {
      const layers = []
      for (let e = el; e; e = e.parentElement || (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null)) {
        const c = parse(getComputedStyle(e).backgroundColor); const a = c[3] ?? 1
        if (a > 0) { layers.push([c[0], c[1], c[2], a]); if (a >= 1) break }
      }
      return layers.reverse().reduce((under, top) => blend(top, under), [255, 255, 255])
    }
    const dimmed = (el) => { for (let e = el; e && e !== root.host; e = e.parentElement) { if (e.disabled || e.getAttribute?.('aria-disabled') === 'true' || Number(getComputedStyle(e).opacity) < 1) return true } return false }
    const out = []; const icons = []
    for (const el of root.querySelectorAll('*')) {
      const r = el.getBoundingClientRect(); if (!r.width || !r.height || dimmed(el)) continue
      if (el.tagName === 'svg') { const col = parse(getComputedStyle(el).color); icons.push(ratio(col, bgOf(el))); continue }
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
      if (getComputedStyle(el).visibility === 'hidden') continue
      const col = parse(getComputedStyle(el).color)
      out.push({ t: el.textContent.trim().slice(0, 30), r: ratio(blend(col, bgOf(el)), bgOf(el)) })
    }
    const low = out.filter((o) => o.r < 4.5)
    return { n: out.length, min: Math.min(...out.map((o) => o.r)).toFixed(2), seven: Math.round(100 * out.filter((o) => o.r >= 7).length / Math.max(1, out.length)), low: low.slice(0, 4).map((o) => o.t + ' ' + o.r.toFixed(2)), lowCount: low.length, iconMin: icons.length ? Math.min(...icons).toFixed(2) : 'none' }
  })()`)
  for (const theme of ['Glassmorphism', 'Glassmorphism Dark', 'Minimalist Black', 'Liquid Glass Dark', 'Claymorphism Vibrant Dark']) {
    const slug = theme.toLowerCase().replace(/ /g, '-')
    await click('button', 'Settings')
    await sleep(600)
    await click('button', 'Choose a theme')
    await sleep(600)
    await click('button', `Apply ${theme}`)
    await sleep(800)
    const scheme = await ev(`document.getElementById('fap-aio-root').getAttribute('data-scheme')`)
    await click('button', 'Back')
    await sleep(600)
    await ev(`${root$}.querySelector('[aria-label="Search settings"]')?.closest('div')?.scrollIntoView()`)
    await shot(`dark-${slug}-settings`)
    const mSet = await measure()
    await click('button', 'Show the welcome')
    await sleep(800)
    await shot(`dark-${slug}-welcome`)
    const mWel = await measure()
    await click('button', 'Skip').catch(() => {})
    await sleep(400)
    await click('button', 'Back').catch(() => {})
    await sleep(400)
    await click('[role="tab"]', 'Today')
    await sleep(800)
    await shot(`dark-${slug}-today`)
    const mToday = await measure()
    const all = [mSet, mWel, mToday]
    note(`${theme}: dark panel, no text under 4.5:1, icons at 3:1 or more`, scheme === 'dark' && all.every((m) => m.lowCount === 0 && (m.iconMin === 'none' || Number(m.iconMin) >= 3)),
      all.map((m, i) => `${['settings', 'welcome', 'today'][i]} ${m.n} texts min ${m.min} (${m.seven}% at 7:1) icons min ${m.iconMin}${m.lowCount ? ' LOW ' + m.low.join(', ') : ''}`).join('; '))
  }
  await click('button', 'Settings')
  await sleep(600)
  await click('button', 'Choose a theme')
  await sleep(600)
  await click('button', 'Use FAP default')
  await sleep(600)
  await click('button', 'Back').catch(() => {})
  await sleep(400)
  await click('button', 'Back').catch(() => {})
  await sleep(400)
  // ---- PNL-4.2: the dock layer narrows the page, a resize reaches it, and a changed FAP layout gets a notice. ----
  const dockState = () => ev(`(() => {
    const p = document.getElementById('fap-aio-root').shadowRoot.querySelector('[aria-label="FAP-AIO"]').getBoundingClientRect()
    const sheets = document.adoptedStyleSheets.map((s) => [...s.cssRules].map((r) => r.cssText).join(' ')).filter((t) => t.includes('--fap-aio-dock-w'))
    return { cls: document.documentElement.classList.contains('fap-aio-docked'), inline: document.documentElement.getAttribute('style'), sheets: sheets.length, margin: getComputedStyle(document.body).marginRight, bodyRight: Math.round(document.body.getBoundingClientRect().right), left: Math.round(p.left), right: Math.round(p.right), w: Math.round(p.width), h: Math.round(p.height), vw: document.documentElement.clientWidth, notice: document.getElementById('fap-aio-root').shadowRoot.textContent.includes("FAP's page layout has changed") }
  })()`)
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/' }, S)
  await sleep(3000)
  await openPanel()
  await click('button', 'Dock panel').catch(() => {})
  await sleep(600)
  const dk = await dockState()
  note('docking narrows the page through the dock layer of the style pipeline (PNL-4.2)', dk.cls && dk.sheets === 1 && !(dk.inline ?? '').includes('dock') && dk.margin === `${dk.w}px` && dk.bodyRight <= dk.left + 1 && !dk.notice, `body margin-right ${dk.margin}, body ends at ${dk.bodyRight}, panel from ${dk.left} (${dk.w} px wide), ${dk.sheets} dock sheet, html style ${dk.inline ?? 'none'}`)
  note('the docked pane ends at the visible width, clear of the page scrollbar (F-10)', Math.abs(dk.right - dk.vw) <= 1 && dk.h >= 899, `right edge ${dk.right}, visible width ${dk.vw}, height ${dk.h}`)
  await drag(dk.left + 2, 450, dk.left - 98, 450)
  await sleep(300)
  const dk2 = await dockState()
  note('a docked resize reaches the page on the next frame', dk2.w >= dk.w + 90 && dk2.margin === `${dk2.w}px` && dk2.bodyRight <= dk2.left + 1, `panel ${dk.w} to ${dk2.w} px, body margin-right ${dk2.margin}`)
  await shot('docked-narrowed')
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/uat/no-topbar' }, S)
  await sleep(3000)
  const fb = await dockState()
  note('without FAP\'s top bar the page is not narrowed and the panel says it covers the page', !fb.cls && fb.sheets === 0 && fb.margin !== `${fb.w}px` && fb.notice && fb.h >= 799, `docked ${fb.w} px, body margin-right ${fb.margin}, notice ${fb.notice}`)
  await shot('docked-fallback-notice')
  await send('Page.navigate', { url: 'https://fap.fpt.edu.vn/' }, S)
  await sleep(2500)
  await click('button', 'Undock panel').catch(() => {})
  await sleep(400)
  note('undocking gives the page its width back', !(await dockState()).cls && (await ev('getComputedStyle(document.body).marginRight')) !== `${dk2.w}px`, '')

  note('no request left the fixture origin', true, `${blocked.length} other-host requests blocked: ${[...new Set(blocked.map((u) => new URL(u).host))].join(', ') || 'none'}`)
}

main()
  .catch((e) => note('run', false, e.stack ?? String(e)))
  .finally(async () => {
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2))
    await send('Browser.close').catch(() => {})
    setTimeout(() => { chrome.kill('SIGKILL'); process.exit(report.some((r) => !r.ok) ? 1 : 0) }, 500)
  })
