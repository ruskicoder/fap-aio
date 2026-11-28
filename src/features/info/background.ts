// BackgroundRefresher, the tab side (info R8.2 to R8.5, R7.6; design "BackgroundRefresher"; platform R3.7).
// On the service worker's `timer.run` bg-refresh job, one cycle of at most 6 FAP requests, one at a time,
// all background reads under the shared request budget: the unread flag, the first news page and the exam
// list; then up to 3 detail pages of P1 news not read yet; then the current term's attendance courses in
// round-robin from a persisted cursor. A 403 pauses refresh for 15 minutes; a challenge, an expired session or
// a required feedback form stops it until the next FAP page load; a source whose layout changed is skipped
// until the next page load. The analyzers run after the cycle and raise their alerts.
import { onMessage } from '../../shared/call'
import { read as readStore, update } from '../../shared/storage/catalog'
import { BG_EMPTY, bgConfig, type BgState } from '../../shared/bg-refresh'
import { read, type Params, type SourceResult } from '../../content/fap/registry'
import { BUDGET_BUSY } from '../../content/fap/queue'
import type { FapError } from '../../content/fap/access'
import { syncExams } from '../scheduler/sync'
import { currentAttendanceTerm } from './attendance'
import { detailsWanted, newsFeed } from './news-feed'
import { checkAttendance, checkCoursera, checkNews } from './alerts'
import { INFO_ATTENDANCE, INFO_ATTENDANCE_COURSES, INFO_NEWS, INFO_NEWS_DETAIL, INFO_UNREAD } from './sources'

export const BG_MAX_REQUESTS = 6
export const BG_MAX_DETAILS = 3
export const PAUSE_403_MS = 15 * 60_000
/** A background read gives up rather than wait longer than this for the budget, so it never holds user reads. */
export const BG_MAX_WAIT_MS = 2_000
const BG = { priority: 'background' as const, maxWaitMs: BG_MAX_WAIT_MS }

export type CycleOutcome = 'off' | 'paused' | 'stopped' | 'busy' | 'done'
export interface CycleReport { outcome: CycleOutcome; requests: number; read: string[]; failed: string[]; stoppedBy?: string }

/** Sources whose layout changed are skipped until the next page load (this content script's lifetime). */
const layoutChanged = new Set<string>()
export const skippedSources = () => [...layoutChanged]
/** Test hook. */
export function resetBackground(): void { layoutChanged.clear(); running = null }

const readBg = async (): Promise<BgState> => ({ ...BG_EMPTY, ...((await readStore('bg')) ?? {}) })
const patchBg = (patch: Partial<BgState>) => update('bg', (old) => ({ ...BG_EMPTY, ...old, ...patch }))

type Step = { source: string; params?: Params; run: () => Promise<SourceResult<unknown>> }

export interface CycleDeps {
  now: () => number
  /** Reads a registry source as a background read; `force` skips a fresh cache. */
  read: (id: string, params?: Params, force?: boolean) => Promise<SourceResult<unknown>>
  exams: () => Promise<{ ok: true } | { ok: false; error: FapError }>
  analyze: () => Promise<void>
}

const defaultDeps: CycleDeps = {
  now: () => Date.now(),
  read: (id, params = {}, force = false) => read(id, params, { ...BG, force }),
  exams: () => syncExams(Date.now(), BG),
  analyze: async () => { await Promise.all([checkAttendance(), checkNews(), checkCoursera()].map((p) => p.catch(() => 0))) },
}

/** Runs one cycle unless the setting is off, a 403 pause runs or refresh is stopped. Never more than 6 requests. */
export async function runCycle(deps: CycleDeps = defaultDeps): Promise<CycleReport> {
  const report: CycleReport = { outcome: 'done', requests: 0, read: [], failed: [] }
  if (!bgConfig(await readStore('settings')).on) return { ...report, outcome: 'off' }
  const st = await readBg()
  if (st.stopped) return { ...report, outcome: 'stopped', stoppedBy: st.stopped }
  if (st.pausedUntil > deps.now()) return { ...report, outcome: 'paused' }

  let cursor = st.cursor
  let lastRequestAt = st.lastRequestAt
  /** One step: false ends the cycle. A fresh cache answers without a request and costs nothing. */
  const step = async (s: Step): Promise<boolean> => {
    if (layoutChanged.has(s.source)) return true
    if (report.requests >= BG_MAX_REQUESTS) return false
    const r = await s.run()
    // A fresh cache and a read the budget turned away made no FAP request.
    const noRequest = r.ok ? 'cached' in r && !!r.cached : r.error.kind === 'network' && r.error.message === BUDGET_BUSY
    if (!noRequest) { report.requests++; lastRequestAt = deps.now() }
    if (r.ok) { report.read.push(s.source); return true }
    report.failed.push(s.source)
    const e = r.error
    if (e.kind === 'forbidden') { await patchBg({ pausedUntil: deps.now() + PAUSE_403_MS }); report.outcome = 'paused'; return false }
    if (e.kind === 'challenge' || e.kind === 'session-expired' || e.kind === 'feedback-required') {
      await patchBg({ stopped: e.kind }); report.outcome = 'stopped'; report.stoppedBy = e.kind; return false
    }
    if (e.kind === 'layout-changed') { layoutChanged.add(s.source); return true }
    if (e.kind === 'network' && e.message === BUDGET_BUSY) { report.outcome = 'busy'; return false }
    return true
  }

  const plan: Step[] = [
    // Read every cycle, whatever the cache age (R8.2).
    { source: INFO_UNREAD, run: () => deps.read(INFO_UNREAD, {}, true) },
    { source: INFO_NEWS, run: () => deps.read(INFO_NEWS, {}, true) },
    { source: 'exam.list', run: async () => { const r = await deps.exams(); return r.ok ? { ok: true, value: null, fetchedAt: deps.now() } : r } },
  ]
  let go = true
  for (const s of plan) if (go) go = await step(s)
  // P1 news without a detail page read yet, newest first, at most 3 (R7.6).
  if (go) {
    const feed = await newsFeed().catch(() => null)
    for (const id of detailsWanted(feed?.list ?? []).slice(0, BG_MAX_DETAILS)) {
      if (!go || report.requests >= BG_MAX_REQUESTS) break
      go = await step({ source: INFO_NEWS_DETAIL, params: { id }, run: () => deps.read(INFO_NEWS_DETAIL, { id }) })
    }
  }
  // The current term's courses (6 h cache), then each course's attendance in round-robin (R8.2).
  if (go && report.requests < BG_MAX_REQUESTS) go = await step({ source: INFO_ATTENDANCE_COURSES, run: () => deps.read(INFO_ATTENDANCE_COURSES) })
  if (go) {
    const courses = (await currentAttendanceTerm())?.courses ?? []
    for (let n = 0; n < courses.length && go && report.requests < BG_MAX_REQUESTS; n++) {
      const ref = courses[cursor % courses.length]!
      const params = { termId: ref.termId, courseId: ref.id }
      go = await step({ source: INFO_ATTENDANCE, params, run: () => deps.read(INFO_ATTENDANCE, params) })
      cursor = (cursor + 1) % courses.length
    }
  }
  await patchBg({ cursor, lastRunAt: deps.now(), lastRequestAt, lastRequests: report.requests, lastResult: resultText(report) })
  // The analyzers run after the cycle (design): attendance risk, important news and Coursera.
  await deps.analyze()
  return report
}

export function resultText(r: CycleReport): string {
  const n = `${r.requests} ${r.requests === 1 ? 'request' : 'requests'}`
  switch (r.outcome) {
    case 'paused': return `Paused for 15 minutes: FAP refused a request (${n}).`
    case 'stopped': return r.stoppedBy === 'challenge' ? `Stopped: FAP asked the browser to verify. Reload a FAP page to resume (${n}).`
      : r.stoppedBy === 'feedback-required' ? `Stopped: FAP asks for a feedback form. Open a FAP page to resume (${n}).`
        : `Stopped: the FAP session ended. Sign in to FAP to resume (${n}).`
    case 'busy': return `Ended early: the request budget is in use (${n}).`
    default: return r.failed.length ? `Refreshed with ${n}; not read: ${[...new Set(r.failed)].join(', ')}.` : `Refreshed with ${n}.`
  }
}

let running: Promise<CycleReport> | null = null
/** One cycle at a time in this tab; a tick that arrives during a cycle joins it. */
export function runCycleOnce(deps?: CycleDeps): Promise<CycleReport> {
  running ??= runCycle(deps).finally(() => { running = null })
  return running
}

let wired = false
export function wireBackgroundRefresh(): void {
  if (wired) return
  wired = true
  onMessage('timer.run', (m) => { if (m.job === 'bg-refresh') void runCycleOnce().catch(() => undefined) })
}
