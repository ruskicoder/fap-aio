// INF-3.1: background refresh, the service worker schedule and the tab's cycle (info R8.1 to R8.5, R8.7, R7.6;
// platform R3.7).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { installFakeChrome, type FakeChrome } from './helpers/fake-chrome'

const { syncBgRefresh, bgRefreshTick, clearBgStop } = await import('../src/background/bg-refresh')
const { keepAliveTick } = await import('../src/background/keepalive')
const { budget } = await import('../src/background/budget-handlers')
const { BG_ALARM } = await import('../src/shared/bg-refresh')
import type { CycleDeps } from '../src/features/info/background'
const { runCycle, resetBackground, resultText, BG_MAX_REQUESTS, PAUSE_403_MS } = await import('../src/features/info/background')
const { FapQueue, BUDGET_BUSY } = await import('../src/content/fap/queue')
const { read, write } = await import('../src/shared/storage/catalog')

const NOW = Date.parse('2026-11-17T09:00:00+07:00')
const rules = JSON.parse(readFileSync('data/news/news-rules.json', 'utf8'))
let c: FakeChrome
beforeEach(async () => {
  c = installFakeChrome()
  resetBackground()
  await chrome.storage.session.set({ 'tabs.known': { ready: { 7: 1 }, focused: 7 } })
  c.runtime.onMessage.addListener((m: { type: string; codes?: string[] }, _s: unknown, respond: (r: unknown) => void) => {
    if (m.type === 'data.file') respond({ ok: true, value: rules })
    else if (m.type === 'data.rules') respond({ ok: true, value: { dataVersion: 1, scrapedAt: '', rules: {}, subjects: {} } })
    else return false
    return false
  })
})

describe('schedule in the service worker', () => {
  it('is on by default every 6 minutes, follows the period setting and clears the alarm when off', async () => {
    expect(await syncBgRefresh()).toBe(true)
    expect((await c.alarms.get(BG_ALARM))?.periodInMinutes).toBe(6)
    await write('settings', { 'background.periodMin': 2 })
    await syncBgRefresh()
    expect((await c.alarms.get(BG_ALARM))?.periodInMinutes).toBe(2)
    await write('settings', { 'background.periodMin': 9 })
    await syncBgRefresh()
    expect((await c.alarms.get(BG_ALARM))?.periodInMinutes).toBe(6)
    await write('settings', { 'background.enabled': false })
    expect(await syncBgRefresh()).toBe(false)
    expect(await c.alarms.get(BG_ALARM)).toBeUndefined()
    expect(await bgRefreshTick(NOW)).toBe('off')
    expect(c.tabs._sent).toEqual([])
  })

  it('routes a tick to the focused FAP tab unless paused, stopped or no tab is open', async () => {
    expect(await bgRefreshTick(NOW)).toBe('sent')
    expect(c.tabs._sent).toEqual([{ tabId: 7, msg: { v: 1, type: 'timer.run', job: 'bg-refresh' } }])
    await write('bg', { pausedUntil: NOW + 60_000, stopped: null, cursor: 0, lastRunAt: null, lastRequestAt: null, lastRequests: 0, lastResult: null })
    expect(await bgRefreshTick(NOW)).toBe('paused')
    expect(await bgRefreshTick(NOW + 61_000)).toBe('sent')
    await write('bg', { pausedUntil: 0, stopped: 'challenge', cursor: 0, lastRunAt: null, lastRequestAt: null, lastRequests: 0, lastResult: null })
    expect(await bgRefreshTick(NOW)).toBe('stopped')
    expect(await clearBgStop()).toBe(true) // the next FAP page load
    expect(await bgRefreshTick(NOW)).toBe('sent')
    await chrome.storage.session.set({ 'tabs.known': { ready: {}, focused: null } })
    expect(await bgRefreshTick(NOW)).toBe('no-tab')
  })

  it('a background request within the keep-alive interval counts as the keep-alive request (R8.7)', async () => {
    await write('settings', { 'session.keepAlive.enabled': true })
    const g = await budget.acquire('background', 7, NOW - 2 * 60_000)
    expect(g.kind).toBe('grant')
    if (g.kind === 'grant') await budget.release(g.grantId, 'ok', NOW - 2 * 60_000)
    expect(await keepAliveTick(NOW)).toBe('recent')
  })
})

// ---- the cycle in the tab ----------------------------------------------------------------------

const courses = Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, termId: 't', label: `S (SUB10${i}) (G)`, code: `SUB10${i}` }))
const putTerm = () => write('cache:grades.attendanceTerm', { entries: { '[]': { value: { terms: [], selectedTermId: 't', courses, selectedCourseId: null, sheet: null }, fetchedAt: NOW } } })
const ok = (cached = false) => ({ ok: true as const, value: null, fetchedAt: NOW, ...(cached ? { cached: true } : {}) })

function deps(over: Partial<CycleDeps> & { fail?: Record<string, import('../src/content/fap/access').FapError> } = {}) {
  const calls: string[] = []
  const forced: string[] = []
  const analyze = vi.fn(async () => {})
  const d: CycleDeps = {
    now: () => NOW,
    read: async (id, params = {}, force = false) => {
      calls.push(params.courseId ? `${id}:${params.courseId}` : params.id ? `${id}:${params.id}` : id)
      if (force) forced.push(id)
      const e = over.fail?.[id]
      if (e) return { ok: false, error: e }
      return ok(id === 'grades.attendanceTerm')
    },
    exams: async () => { calls.push('exam.list'); const e = over.fail?.['exam.list']; return e ? { ok: false, error: e } : { ok: true } },
    analyze,
    ...over,
  }
  return { d, calls, analyze, forced }
}

describe('refresh cycle', () => {
  it('reads unread, news and exams, then attendance round-robin, never more than 6 requests, then analyzes', async () => {
    await putTerm()
    const a = deps()
    const r1 = await runCycle(a.d)
    expect(a.calls).toEqual(['info.unread', 'info.news', 'exam.list', 'grades.attendanceTerm', 'grades.attendance:c0', 'grades.attendance:c1', 'grades.attendance:c2'])
    expect([r1.outcome, r1.requests]).toEqual(['done', BG_MAX_REQUESTS])
    expect(a.analyze).toHaveBeenCalledOnce()
    expect(a.forced).toEqual(['info.unread', 'info.news']) // every cycle, whatever the cache age
    const b = deps()
    await runCycle(b.d)
    expect(b.calls.slice(4)).toEqual(['grades.attendance:c3', 'grades.attendance:c4', 'grades.attendance:c0'])
    expect(await read('bg')).toMatchObject({ cursor: 1, lastRunAt: NOW, lastRequestAt: NOW, lastRequests: 6, lastResult: 'Refreshed with 6 requests.' })
  })

  it('reads the detail page of a P1 item without one, inside the 6 requests', async () => {
    await putTerm()
    await write('cache:info.news', { entries: { '[]': { value: [
      { id: 'n1', title: '[Khảo thí] Danh sách sinh viên không đủ điều kiện dự thi FE Fall2026', type: '', createdAt: '2026-11-16T08:00', createdText: '', expiresAt: null, pinned: false, url: '/News/Detail/n1' },
      { id: 'n2', title: '[Thư viện] Sách mới', type: '', createdAt: '2026-11-16T07:00', createdText: '', expiresAt: null, pinned: false, url: '/News/Detail/n2' },
    ], fetchedAt: NOW } } })
    const a = deps()
    await runCycle(a.d)
    expect(a.calls).toEqual(['info.unread', 'info.news', 'exam.list', 'info.newsDetail:n1', 'grades.attendanceTerm', 'grades.attendance:c0', 'grades.attendance:c1'])
  })

  it('pauses 15 minutes on a 403 and skips cycles until then', async () => {
    const a = deps({ fail: { 'info.news': { kind: 'forbidden', status: 403 } } })
    const r = await runCycle(a.d)
    expect([r.outcome, r.requests, a.calls]).toEqual(['paused', 2, ['info.unread', 'info.news']])
    expect((await read('bg'))!.pausedUntil).toBe(NOW + PAUSE_403_MS)
    const b = deps()
    expect((await runCycle(b.d)).outcome).toBe('paused')
    expect(b.calls).toEqual([])
    expect((await runCycle({ ...b.d, now: () => NOW + PAUSE_403_MS + 1 })).outcome).toBe('done')
  })

  it('stops on a challenge or an expired session until the next FAP page load', async () => {
    for (const kind of ['challenge', 'session-expired'] as const) {
      await write('bg', { pausedUntil: 0, stopped: null, cursor: 0, lastRunAt: null, lastRequestAt: null, lastRequests: 0, lastResult: null })
      const a = deps({ fail: { 'info.unread': { kind } as import('../src/content/fap/access').FapError } })
      const r = await runCycle(a.d)
      expect([r.outcome, r.stoppedBy, a.calls]).toEqual(['stopped', kind, ['info.unread']])
      const b = deps()
      expect((await runCycle(b.d)).outcome).toBe('stopped')
      expect(b.calls).toEqual([])
      await clearBgStop()
      expect((await runCycle(deps().d)).outcome).toBe('done')
    }
    expect(resultText({ outcome: 'stopped', stoppedBy: 'challenge', requests: 1, read: [], failed: [] })).toContain('Reload a FAP page')
  })

  it('never runs while the setting is off', async () => {
    await write('settings', { 'background.enabled': false })
    const a = deps()
    expect((await runCycle(a.d)).outcome).toBe('off')
    expect(a.calls).toEqual([])
    expect(a.analyze).not.toHaveBeenCalled()
  })

  it('skips a source whose layout changed until the next page load, and ends early when the budget is busy', async () => {
    const a = deps({ fail: { 'info.news': { kind: 'layout-changed', source: 'info.news', detail: 'x' } } })
    await runCycle(a.d)
    const b = deps()
    await runCycle(b.d)
    expect(b.calls.slice(0, 2)).toEqual(['info.unread', 'exam.list'])
    const busy = deps({ fail: { 'info.unread': { kind: 'network', message: BUDGET_BUSY } } })
    const r = await runCycle(busy.d)
    expect([r.outcome, r.requests, busy.calls]).toEqual(['busy', 0, ['info.unread']])
  })
})

describe('budget share', () => {
  it('a background read gives up instead of holding the queue when the budget asks for a long wait', async () => {
    c.runtime.onMessage.addListener((m: { type: string }, _s: unknown, respond: (r: unknown) => void) => {
      if (m.type === 'budget.acquire') respond({ ok: true, value: { kind: 'wait', retryAfterMs: 5_000, remaining: 0, reason: 'background' } })
      return false
    })
    const q = new FapQueue()
    const fn = vi.fn(async () => ({ ok: true as const, value: 1, fetchedAt: 1 }))
    expect(await q.run('background', 'info.news', fn, 2_000)).toEqual({ ok: false, error: { kind: 'network', message: BUDGET_BUSY } })
    expect(fn).not.toHaveBeenCalled()
  })
})
