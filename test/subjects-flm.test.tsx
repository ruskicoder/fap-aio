// @vitest-environment happy-dom
// INF-4.2: "Refresh from FLM" on the subject detail (platform R6.1, R6.2, R6.4, R6.5). The service worker is
// a scripted fake: it answers perm.request, flm.refresh, flm.remove and data.subject like PLT-8.1 and PLT-9.2.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import axe from 'axe-core'
import { installFakeChrome } from './helpers/fake-chrome'
import type { FlmRefreshResult, SubjectEntry } from '../src/shared/data/types'
import type { Reply } from '../src/shared/messages'

vi.mock('../src/content/fap/queue', () => ({
  queuedGet: vi.fn(async () => ({ ok: false, error: { kind: 'network' } })),
  queue: { current: { pending: 0, waiting: null, stopped: false }, subscribe: () => () => {} },
}))
const { SubjectsView } = await import('../src/features/info/views/SubjectsView')
const { registerInfoSources } = await import('../src/features/info/sources')
const { SIGN_IN_TEXT, readTime } = await import('../src/features/info/views/FlmRefresh')
const { dataClient } = await import('../src/content/data-client')

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const wait = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })

const FETCHED = Date.UTC(2026, 10, 29, 7, 5)
const packaged: SubjectEntry = { code: 'ZZZ101', syllabusId: 98000, approvedDate: '2020-01-10', rules: null, full: null, source: 'packaged' }
const liveEntry: SubjectEntry = { ...packaged, syllabusId: 99001, approvedDate: '2024-12-01', source: 'live', fetchedAt: FETCHED }

interface Script { granted: boolean; refresh: Reply<FlmRefreshResult>; entry: SubjectEntry | null }
let script: Script
let sent: { type: string; [k: string]: unknown }[]

beforeEach(() => {
  const c = installFakeChrome()
  registerInfoSources()
  dataClient().clear() // the tab's client caches entries across tests
  sent = []
  script = { granted: true, refresh: { ok: true, value: { outcome: 'updated', code: 'ZZZ101', syllabusId: 99001, approvedDate: '2024-12-01', fetchedAt: FETCHED } }, entry: packaged }
  c.runtime.onMessage.addListener((m: { type: string; [k: string]: unknown }, _s: unknown, respond: (r: unknown) => void) => {
    sent.push(m)
    if (m.type === 'data.search') respond({ ok: true, value: [{ code: 'ZZZ101', name: 'Sample Systems', nameVi: null, credits: 3 }] })
    else if (m.type === 'data.subject') respond({ ok: true, value: script.entry })
    else if (m.type === 'data.rules') respond({ ok: true, value: { dataVersion: 1, scrapedAt: '', rules: {}, subjects: {} } })
    else if (m.type === 'perm.request') respond({ ok: true, value: { granted: script.granted } })
    else if (m.type === 'flm.refresh') {
      if (script.refresh.ok && script.refresh.value.outcome === 'updated') script.entry = liveEntry
      respond(script.refresh)
    } else if (m.type === 'flm.remove') { script.entry = packaged; respond({ ok: true, value: { removed: true } }) }
    else respond({ ok: true, value: null })
    return false
  })
})

async function openSubject() {
  const el = document.createElement('div')
  document.body.replaceChildren(el)
  await act(async () => { createRoot(el).render(<SubjectsView />) })
  await wait()
  const box = el.querySelector<HTMLInputElement>('input[type="search"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'ZZZ')
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await wait(200)
  await act(async () => { [...el.querySelectorAll<HTMLButtonElement>('li button')].find((b) => b.textContent?.startsWith('ZZZ101'))!.click() })
  await wait(); await wait()
  return el
}
const buttonNamed = (el: Element, name: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === name)
async function click(el: Element, name: string) {
  await act(async () => { buttonNamed(el, name)!.click() })
  await wait(); await wait()
}

describe('Refresh from FLM', () => {
  it('asks for FLM access, reads the subject, and shows the live badge with the read time', async () => {
    const el = await openSubject()
    expect(buttonNamed(el, 'Refresh from FLM')).toBeTruthy()
    expect(el.textContent).not.toContain('Live from FLM')
    await click(el, 'Refresh from FLM')
    expect(sent.filter((m) => m.type === 'perm.request' || m.type === 'flm.refresh')).toEqual([
      { v: 1, type: 'perm.request', perm: 'flm', reason: 'Refresh ZZZ101 from FLM' },
      { v: 1, type: 'flm.refresh', code: 'ZZZ101' },
    ])
    expect(el.textContent).toContain('Updated from FLM: syllabus 99001, approved 2024-12-01.')
    expect(el.textContent).toContain(`Live from FLM read ${readTime(FETCHED)}`)
    expect(readTime(FETCHED)).toBe('29 Nov 2026, 14:05')
    expect(el.textContent).toContain('Approved: 2024-12-01')
    expect(sent.filter((m) => m.type === 'data.subject')).toHaveLength(2)
  })

  it('removes the live copy so the packaged syllabus applies again', async () => {
    script.entry = liveEntry
    const el = await openSubject()
    expect(el.textContent).toContain('Live from FLM')
    await click(el, 'Remove live copy')
    expect(sent.filter((m) => m.type === 'flm.remove')).toEqual([{ v: 1, type: 'flm.remove', code: 'ZZZ101' }])
    expect(el.textContent).not.toContain('Live from FLM')
    expect(el.textContent).toContain("Live copy removed. The syllabus from FAP-AIO's data applies again.")
    expect(el.textContent).toContain('Approved: 2020-01-10')
  })

  it('prompts to sign in to FLM with a link that opens FLM in a new tab, keeping the data', async () => {
    script.refresh = { ok: true, value: { outcome: 'signed-out', signInUrl: 'https://flm.fpt.edu.vn/' } }
    const el = await openSubject()
    await click(el, 'Refresh from FLM')
    expect(el.textContent).toContain(SIGN_IN_TEXT)
    expect(SIGN_IN_TEXT).toBe('Sign in to FLM to refresh syllabi')
    const a = [...el.querySelectorAll('a')].find((x) => x.textContent === 'Open FLM to sign in')!
    expect([a.href, a.target, a.rel]).toEqual(['https://flm.fpt.edu.vn/', '_blank', 'noopener noreferrer'])
    expect(el.textContent).not.toContain('Live from FLM')
    expect(el.textContent).toContain('Approved: 2020-01-10')
    expect(buttonNamed(el, 'Refresh from FLM')!.disabled).toBe(false)
    const r = await axe.run(el, { rules: { 'color-contrast': { enabled: false }, 'target-size': { enabled: false }, region: { enabled: false } }, resultTypes: ['violations'] })
    expect(r.violations.map((v) => v.id)).toEqual([])
  })

  it('says when FLM has no syllabus, when access is refused, and when FLM cannot be reached', async () => {
    script.refresh = { ok: true, value: { outcome: 'not-found', code: 'ZZZ101' } }
    const el = await openSubject()
    await click(el, 'Refresh from FLM')
    expect(el.textContent).toContain('FLM has no syllabus for ZZZ101. The data shown stays.')

    script.refresh = { ok: false, error: { kind: 'flm-unreachable', detail: 'Failed to fetch' } }
    await click(el, 'Refresh from FLM')
    expect(el.textContent).toContain('FLM could not be reached. Check your connection, then try again.')

    script.granted = false
    const before = sent.filter((m) => m.type === 'flm.refresh').length
    await click(el, 'Refresh from FLM')
    expect(el.textContent).toContain('FLM access was not granted, so nothing was read.')
    expect(sent.filter((m) => m.type === 'flm.refresh')).toHaveLength(before)
  })

  it('offers the read for a subject without packaged data', async () => {
    script.entry = null
    const el = await openSubject()
    expect(el.textContent).toContain('No FLM syllabus found for ZZZ101.')
    await click(el, 'Refresh from FLM')
    expect(el.querySelector('h2')!.textContent).toBe('ZZZ101 · ZZZ101')
    expect(el.textContent).toContain('Live from FLM')
  })
})
