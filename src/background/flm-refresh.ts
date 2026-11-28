// Live FLM read, `flm.refresh { code }` (platform R6.1 to R6.5; design "Live FLM read"). Decision D-1
// (2026-11-29, owner default while G-FLM-COOKIE is waived): the service worker fetches FLM with
// credentials: 'include' under the optional FLM host permission; there is no content-script fallback.
// Steps: the permission through the grant window (PLT-8.1), the search page, a pause of FLM_GAP_MS, the
// detail page. GET only, two requests per subject at most, never in the background. The requesting FAP
// tab parses both pages (no DOM parser here) and the result is stored as an override (PLT-9.1).
import { z } from 'zod'
import { subjectFull, subjectRule, type SubjectFull, type SubjectRule } from '../shared/data/schemas'
import type { FlmRefreshResult } from '../shared/data/types'
import { PROTOCOL_VERSION, type Outgoing, type Reply } from '../shared/messages'
import { fail, ok, register } from './router'
import { requestPermission } from './permissions'
import { withData } from './data/handlers'
import type { DataDeps, SubjectRecord } from './data/db'
import { storeOverride } from './data/overrides'
import { overrideWins } from './data/query'

export const FLM_ORIGIN = 'https://flm.fpt.edu.vn'
/** Where the sign-in prompt sends the student; the extension never signs in for them (R6.4). */
export const FLM_SIGN_IN_URL = 'https://flm.fpt.edu.vn/'
/** Pause between the end of one FLM request and the start of the next, across jobs (R6.3). */
export const FLM_GAP_MS = 2_500
export const FLM_TIMEOUT_MS = 15_000

export const flmSearchUrl = (code: string) =>
  `https://flm.fpt.edu.vn/gui/role/student/SyllabusManagement?searchOn=Code&keyword=${encodeURIComponent(code)}`
export const flmDetailUrl = (sylId: number) => `https://flm.fpt.edu.vn/gui/role/student/SyllabusDetails?sylID=${sylId}`

const CODE_RE = /^[A-Za-z]{2,6}\d{2,4}[A-Za-z]{0,3}$/

/**
 * True when FLM answered with its sign-in instead of the page: 401 or 403, a redirect to another host
 * (an identity provider), or a sign-in path. A page without the expected table is judged by the tab.
 */
export function signedOutResponse(res: { status: number; url: string }): boolean {
  if (res.status === 401 || res.status === 403) return true
  if (!res.url) return false
  let u: URL
  try { u = new URL(res.url) } catch { return true }
  return u.origin !== FLM_ORIGIN || /login|signin|sign-in|logon|account|auth/i.test(u.pathname)
}

const searchReply = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('found'), sylId: z.number().int().positive(), code: z.string().regex(CODE_RE) }),
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('signed-out') }),
])
const parsedReply = z.union([z.object({ error: z.string() }), z.object({ full: subjectFull, rules: subjectRule })])

type Page = { kind: 'page'; html: string } | { kind: 'signed-out' } | { kind: 'error'; detail: string }
type TabMsg = Outgoing<'flm.parseSearch'> | Outgoing<'flm.parse'>

export interface FlmDeps {
  /** The FLM requests only; the data store keeps its own (`data`). */
  fetch?: typeof fetch
  data?: DataDeps
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** The grant window flow; resolves at once when the permission is held. */
  askPermission?: () => Promise<boolean>
  /** Sends a parse request to the FAP tab that asked for the refresh. */
  sendToTab?: (tabId: number, m: TabMsg) => Promise<unknown>
  newId?: () => string
}

export class FlmReader {
  private lastDoneAt = Number.NEGATIVE_INFINITY
  private chain: Promise<unknown> = Promise.resolve()
  private readonly inflight = new Map<string, Promise<Reply<FlmRefreshResult>>>()
  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly f: typeof fetch
  private readonly askPermission: () => Promise<boolean>
  private readonly sendToTab: (tabId: number, m: TabMsg) => Promise<unknown>
  private readonly newId: () => string

  constructor(private readonly deps: FlmDeps = {}) {
    this.now = deps.now ?? Date.now
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.f = deps.fetch ?? ((...a) => fetch(...a))
    this.askPermission = deps.askPermission ?? (() => requestPermission('flm'))
    this.sendToTab = deps.sendToTab ?? ((tabId, m) => chrome.tabs.sendMessage(tabId, { v: PROTOCOL_VERSION, ...m }, { frameId: 0 }))
    this.newId = deps.newId ?? (() => crypto.randomUUID())
  }

  /** One read per code at a time; reads of different codes run one after another (R6.3). */
  refresh(code: string, tabId: number | null): Promise<Reply<FlmRefreshResult>> {
    const key = code.toUpperCase()
    const running = this.inflight.get(key)
    if (running) return running
    const job = this.chain.then(() => this.run(code, tabId))
    this.chain = job.catch(() => undefined)
    const done = job.finally(() => this.inflight.delete(key))
    this.inflight.set(key, done)
    return done
  }

  private async run(code: string, tabId: number | null): Promise<Reply<FlmRefreshResult>> {
    if (!CODE_RE.test(code)) return fail('bad-code', code)
    if (tabId === null) return fail('tab', 'no FAP tab asked for the read')
    if (!(await this.askPermission())) return fail('permission', 'FLM access was not granted')
    const jobId = this.newId()

    const search = await this.get(flmSearchUrl(code))
    if (search.kind === 'signed-out') return ok({ outcome: 'signed-out', signInUrl: FLM_SIGN_IN_URL })
    if (search.kind === 'error') return fail('flm-unreachable', search.detail)
    const found = await this.ask(tabId, { type: 'flm.parseSearch', jobId, html: search.html, code }, searchReply)
    if (!found.ok) return found
    if (found.value.kind === 'signed-out') return ok({ outcome: 'signed-out', signInUrl: FLM_SIGN_IN_URL })
    if (found.value.kind === 'not-found') return ok({ outcome: 'not-found', code })
    const { sylId, code: flmCode } = found.value

    const detail = await this.get(flmDetailUrl(sylId))
    if (detail.kind === 'signed-out') return ok({ outcome: 'signed-out', signInUrl: FLM_SIGN_IN_URL })
    if (detail.kind === 'error') return fail('flm-unreachable', detail.detail)
    const parsed = await this.ask(tabId, { type: 'flm.parse', jobId, html: detail.html, code: flmCode, sylId }, parsedReply)
    if (!parsed.ok) return parsed
    if ('error' in parsed.value) return fail('flm-layout', parsed.value.error)
    const entry = parsed.value
    if (entry.full.code.toUpperCase() !== flmCode.toUpperCase() || entry.full.sylId !== sylId) {
      return fail('flm-layout', `the page for syllabus ${sylId} names ${entry.full.code}`)
    }
    return ok(await this.store(entry))
  }

  /** Stores the syllabus unless the active entry is newer (R6.5, R6.6). */
  private store({ full, rules }: { full: SubjectFull; rules: SubjectRule }): Promise<FlmRefreshResult> {
    return withData(async (db) => {
      const active = await new Promise<SubjectRecord | undefined>((resolve, reject) => {
        const r = db.transaction('subjects').objectStore('subjects').get(full.code) as IDBRequest<SubjectRecord | undefined>
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      const base = { code: full.code, syllabusId: full.sylId, approvedDate: full.approvedDate }
      const candidate = { ...base, rules, full, fetchedAt: 0 }
      if (!overrideWins(candidate, active)) return { outcome: 'current', ...base }
      const rec = await storeOverride(db, { full, rules }, this.now())
      return { outcome: 'updated', ...base, fetchedAt: rec.fetchedAt }
    }, this.deps.data)
  }

  /** One paced GET with the FLM cookie. */
  private async get(url: string): Promise<Page> {
    const wait = this.lastDoneAt + FLM_GAP_MS - this.now()
    if (wait > 0) await this.sleep(wait)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), FLM_TIMEOUT_MS)
    try {
      const res = await this.f(url, { method: 'GET', credentials: 'include', cache: 'no-store', redirect: 'follow', signal: ctl.signal })
      if (signedOutResponse(res)) return { kind: 'signed-out' }
      if (!res.ok) return { kind: 'error', detail: `HTTP ${res.status}` }
      return { kind: 'page', html: await res.text() }
    } catch (e) {
      return { kind: 'error', detail: e instanceof Error ? e.message : String(e) }
    } finally {
      clearTimeout(timer)
      this.lastDoneAt = this.now()
    }
  }

  /** Asks the FAP tab to parse a page and checks its answer, which is untrusted input here. */
  private async ask<T>(tabId: number, m: TabMsg, schema: z.ZodType<T>): Promise<Reply<T>> {
    let reply: unknown
    try {
      reply = await this.sendToTab(tabId, m)
    } catch (e) {
      return fail('tab', e instanceof Error ? e.message : String(e))
    }
    const r = reply as Reply<unknown> | undefined
    if (!r || typeof r !== 'object' || !('ok' in r)) return fail('tab', 'the FAP tab did not answer')
    if (!r.ok) return fail('tab', r.error.detail ?? r.error.kind)
    const checked = schema.safeParse(r.value)
    return checked.success ? ok(checked.data) : fail('flm-layout', `unexpected ${m.type} answer`)
  }
}

export function installFlmRefresh(deps: FlmDeps = {}): FlmReader {
  const reader = new FlmReader(deps)
  register('flm.refresh', (m, ctx) => reader.refresh(m.code, ctx.tabId))
  return reader
}
