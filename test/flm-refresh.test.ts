// @vitest-environment happy-dom
// PLT-9.2: flm.refresh (platform R6.1 to R6.5; D-1 service worker path). FLM answers come from stubbed fetch
// responses built from the committed fixtures; the FAP tab side is the real parser, run in happy-dom.
import { beforeEach, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { readFileSync } from 'node:fs'
import { installFakeChrome, type FakeChrome } from './helpers/fake-chrome'
import { FLM_GAP_MS, FLM_SIGN_IN_URL, FlmReader, flmDetailUrl, flmSearchUrl, installFlmRefresh, signedOutResponse, type FlmDeps } from '../src/background/flm-refresh'
import { openDataDb, writeIndex, type FileRecord, type SubjectRecord } from '../src/background/data/db'
import { lookupSubject } from '../src/background/data/query'
import { handle } from '../src/background/router'
import { parseFlmDetail, parseFlmSearch } from '../src/content/flm/parse'
import { PERMS } from '../src/shared/permissions'
import { installPermissions } from '../src/background/permissions'
import type { MsgOf } from '../src/shared/messages'

const fixture = (name: string) => readFileSync(`test/fixtures/flm/${name}`, 'utf8')
const SEARCH = fixture('syllabus-search.html')
const SEARCH_EMPTY = fixture('syllabus-search-empty.html')
const DETAIL = fixture('syllabus-detail.html')
const LOGIN = fixture('login.html')
const LOGIN_URL = 'https://flm.fpt.edu.vn/Login.aspx?ReturnUrl=%2fgui%2frole%2fstudent%2fSyllabusManagement'

interface Call { url: string; init: RequestInit | undefined; at: number }
type Answer = { body: string; url?: string; status?: number } | Error

/** A fake clock, an FLM that answers from a script, and the FAP tab parsing with the real parser. */
function setup(answers: Answer[], opts: { granted?: boolean } = {}) {
  let clock = 1_000_000
  const calls: Call[] = []
  const tabMsgs: string[] = []
  const deps: FlmDeps = {
    data: { idb: new IDBFactory() },
    now: () => clock,
    sleep: async (ms) => { clock += ms },
    askPermission: async () => opts.granted ?? true,
    newId: () => 'job-1',
    fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, init, at: clock })
      clock += 300 // network time
      const a = answers.shift()
      if (!a) throw new Error(`unexpected request ${url}`)
      if (a instanceof Error) throw a
      const status = a.status ?? 200
      return { ok: status >= 200 && status < 300, status, url: a.url ?? url, text: async () => a.body } as Response
    }) as unknown as typeof fetch,
    sendToTab: async (_tabId, m) => {
      tabMsgs.push(m.type)
      if (m.type === 'flm.parseSearch') return { ok: true, value: parseFlmSearch(m.html, m.code) }
      const p = m as Omit<MsgOf<'flm.parse'>, 'v'>
      return { ok: true, value: parseFlmDetail(p.html, p.code, p.sylId) }
    },
  }
  return { deps, calls, tabMsgs, reader: new FlmReader(deps), clock: () => clock }
}

/** A complete data set with ZZZ101 at the given syllabus, so the data store does not re-index. */
async function seed(deps: FlmDeps, active: Partial<SubjectRecord> | null) {
  const { db } = await openDataDb(deps.data!.idb)
  const files = (['subject-rules.json', 'subject-list.json', 'news-rules.json'] as const).map((name): FileRecord =>
    ({ name, source: 'packaged', dataVersion: 1, sha256: 'x', bytes: 1, schema: 'x@1', body: '{}' }))
  const subjects: SubjectRecord[] = active ? [{ code: 'ZZZ101', syllabusId: 98000, approvedDate: '2020-01-10', rules: null, full: null, source: 'packaged', ...active }] : []
  await writeIndex(db, { files, subjects, search: [] })
  db.close()
}
async function served(deps: FlmDeps, code = 'ZZZ101') {
  const { db } = await openDataDb(deps.data!.idb)
  try { return await lookupSubject(db, code) } finally { db.close() }
}

let c: FakeChrome
beforeEach(() => { c = installFakeChrome() })

describe('flm.refresh, signed in', () => {
  it('reads search then detail with GET and the FLM cookie, 2.5 s apart, and stores a live override', async () => {
    const s = setup([{ body: SEARCH }, { body: DETAIL }])
    await seed(s.deps, {})
    const r = await s.reader.refresh('ZZZ101', 7)
    expect(r).toEqual({ ok: true, value: { outcome: 'updated', code: 'ZZZ101', syllabusId: 99001, approvedDate: '2024-12-01', fetchedAt: s.clock() } })
    expect(s.calls.map((x) => x.url)).toEqual([flmSearchUrl('ZZZ101'), flmDetailUrl(99001)])
    expect(s.calls[0]!.url).toBe('https://flm.fpt.edu.vn/gui/role/student/SyllabusManagement?searchOn=Code&keyword=ZZZ101')
    for (const x of s.calls) expect(x.init).toMatchObject({ method: 'GET', credentials: 'include', cache: 'no-store' })
    // The detail request starts at least 2.5 s after the search response arrived.
    expect(s.calls[1]!.at - (s.calls[0]!.at + 300)).toBeGreaterThanOrEqual(FLM_GAP_MS)
    expect(s.tabMsgs).toEqual(['flm.parseSearch', 'flm.parse'])
    expect(await served(s.deps)).toMatchObject({ source: 'live', syllabusId: 99001, fetchedAt: s.clock(), full: { code: 'ZZZ101', credits: 3 } })
  })

  it('keeps 2.5 s between the requests of two reads, and joins a second click on the same subject', async () => {
    const s = setup([{ body: SEARCH }, { body: DETAIL }, { body: SEARCH_EMPTY }])
    await seed(s.deps, {})
    const [a, b, d] = await Promise.all([s.reader.refresh('ZZZ101', 7), s.reader.refresh('zzz101', 7), s.reader.refresh('ZZZ999', 7)])
    expect(b).toBe(a)
    expect(d).toEqual({ ok: true, value: { outcome: 'not-found', code: 'ZZZ999' } })
    expect(s.calls).toHaveLength(3)
    for (let i = 1; i < s.calls.length; i++) expect(s.calls[i]!.at - (s.calls[i - 1]!.at + 300)).toBeGreaterThanOrEqual(FLM_GAP_MS)
  })

  it('stores nothing when the active syllabus is newer than FLM\'s', async () => {
    const s = setup([{ body: SEARCH }, { body: DETAIL }])
    await seed(s.deps, { syllabusId: 99500, approvedDate: '2025-06-01' })
    expect(await s.reader.refresh('ZZZ101', 7)).toEqual({ ok: true, value: { outcome: 'current', code: 'ZZZ101', syllabusId: 99001, approvedDate: '2024-12-01' } })
    expect(await served(s.deps)).toMatchObject({ source: 'packaged', syllabusId: 99500 })
  })

  it('picks the exact code, active and approved first, from the substring search', () => {
    expect(parseFlmSearch(SEARCH, 'ZZZ101')).toEqual({ kind: 'found', sylId: 99001, code: 'ZZZ101' })
    expect(parseFlmSearch(SEARCH, 'zzz101c')).toEqual({ kind: 'found', sylId: 99002, code: 'ZZZ101c' })
    expect(parseFlmSearch(SEARCH, 'ZZZ10')).toEqual({ kind: 'not-found' })
  })
})

describe('flm.refresh, signed out', () => {
  it('stops after the search when FLM redirects to its sign-in page, and keeps the data', async () => {
    const s = setup([{ body: LOGIN, url: LOGIN_URL }])
    await seed(s.deps, {})
    expect(await s.reader.refresh('ZZZ101', 7)).toEqual({ ok: true, value: { outcome: 'signed-out', signInUrl: FLM_SIGN_IN_URL } })
    expect(FLM_SIGN_IN_URL).toBe('https://flm.fpt.edu.vn/')
    expect(s.calls).toHaveLength(1)
    expect(s.tabMsgs).toEqual([])
    expect(await served(s.deps)).toMatchObject({ source: 'packaged', syllabusId: 98000 })
  })

  it('reads a sign-in page served at the search address as signed out', async () => {
    const s = setup([{ body: LOGIN }])
    await seed(s.deps, {})
    expect((await s.reader.refresh('ZZZ101', 7))).toMatchObject({ ok: true, value: { outcome: 'signed-out' } })
    expect(s.tabMsgs).toEqual(['flm.parseSearch'])
    expect(s.calls).toHaveLength(1)
  })

  it('tells sign-in answers from pages', () => {
    expect(signedOutResponse({ status: 200, url: LOGIN_URL })).toBe(true)
    expect(signedOutResponse({ status: 200, url: 'https://accounts.google.com/o/oauth2/auth' })).toBe(true)
    expect(signedOutResponse({ status: 401, url: flmSearchUrl('ZZZ101') })).toBe(true)
    expect(signedOutResponse({ status: 200, url: flmSearchUrl('ZZZ101') })).toBe(false)
    expect(signedOutResponse({ status: 200, url: flmDetailUrl(1) })).toBe(false)
  })
})

describe('flm.refresh, not found and failures', () => {
  it('says FLM has no syllabus for the code after one request', async () => {
    const s = setup([{ body: SEARCH_EMPTY }])
    await seed(s.deps, null)
    expect(await s.reader.refresh('ZZZ999', 7)).toEqual({ ok: true, value: { outcome: 'not-found', code: 'ZZZ999' } })
    expect(s.calls).toHaveLength(1)
  })

  it('sends nothing to FLM when the permission is refused', async () => {
    const s = setup([], { granted: false })
    expect(await s.reader.refresh('ZZZ101', 7)).toEqual({ ok: false, error: { kind: 'permission', detail: 'FLM access was not granted' } })
    expect(s.calls).toEqual([])
  })

  it('reports an unreachable FLM and a detail page it cannot read, storing nothing', async () => {
    const down = setup([new Error('Failed to fetch')])
    expect(await down.reader.refresh('ZZZ101', 7)).toEqual({ ok: false, error: { kind: 'flm-unreachable', detail: 'Failed to fetch' } })
    const broken = setup([{ body: SEARCH }, { body: '<html><body><p>Maintenance</p></body></html>' }])
    await seed(broken.deps, {})
    expect(await broken.reader.refresh('ZZZ101', 7)).toEqual({ ok: false, error: { kind: 'flm-layout', detail: 'no #table-detail (signed out or layout changed)' } })
    expect(await served(broken.deps)).toMatchObject({ source: 'packaged' })
    const err = setup([{ body: 'error', status: 500 }])
    expect(await err.reader.refresh('ZZZ101', 7)).toEqual({ ok: false, error: { kind: 'flm-unreachable', detail: 'HTTP 500' } })
  })

  it('refuses a code that is not a subject code and a reply the tab did not give', async () => {
    const s = setup([{ body: SEARCH }])
    expect((await s.reader.refresh('../x', 7))).toMatchObject({ ok: false, error: { kind: 'bad-code' } })
    s.deps.sendToTab = async () => ({ ok: true, value: { kind: 'found', sylId: -1, code: 'ZZZ101' } })
    expect(await new FlmReader(s.deps).refresh('ZZZ101', 7)).toEqual({ ok: false, error: { kind: 'flm-layout', detail: 'unexpected flm.parseSearch answer' } })
  })
})

describe('flm.refresh message', () => {
  it('asks for the FLM permission through the grant window before any request', async () => {
    const answers: string[] = []
    installPermissions()
    installFlmRefresh({ fetch: (async (url: string) => { answers.push(url); throw new Error('offline') }) as unknown as typeof fetch, data: { idb: new IDBFactory() } })
    const sender = { id: 'test-extension-id', url: 'https://fap.fpt.edu.vn/Course/Groups', frameId: 0, tab: { id: 3 } as chrome.tabs.Tab }
    const pending = handle({ v: 1, type: 'flm.refresh', code: 'ZZZ101' }, sender)
    await new Promise((r) => setTimeout(r, 0))
    expect(c.windows._created.map((w) => w.url)).toEqual(['chrome-extension://test-extension-id/src/pages/grant/grant.html?perm=flm'])
    expect(answers).toEqual([])
    c.permissions._granted.add(PERMS.flm.origins![0]!)
    await handle({ v: 1, type: 'perm.result', perm: 'flm', granted: true }, { id: 'test-extension-id', url: 'chrome-extension://test-extension-id/src/pages/grant/grant.html?perm=flm', frameId: 0 })
    expect(await pending).toEqual({ ok: false, error: { kind: 'flm-unreachable', detail: 'offline' } })
    expect(answers).toEqual([flmSearchUrl('ZZZ101')])
  })
})
