// @vitest-environment happy-dom
// INF-3.2: on-demand reads per view (info R1.4, R8.6): the cached copy at once, a read on open only when the
// cache is older than its lifetime, cache writes from background reads followed, a forced refresh, errors.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { installFakeChrome } from './helpers/fake-chrome'

const get = vi.fn()
vi.mock('../src/content/fap/queue', () => ({
  queuedGet: (...a: unknown[]) => get(...a),
  queuedGetJson: vi.fn(async () => ({ ok: false, error: { kind: 'network', message: 'x' } })),
  queue: { current: { pending: 0, waiting: null, stopped: false }, subscribe: () => () => {} },
}))
const { register } = await import('../src/content/fap/registry')
const { useSource, SourceBar } = await import('../src/content/panel/use-source')
const { write } = await import('../src/shared/storage/catalog')

;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
const wait = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) })
const MIN = 60_000

function View() {
  const s = useSource<string>('t.src')
  return (
    <div>
      <SourceBar state={s} text="Test" />
      <p data-testid="v">{s.data ?? 'none'}</p>
      {s.error && <p role="alert">{s.error}</p>}
      <p data-testid="stale">{String(s.stale)}</p>
    </div>
  )
}

async function render() {
  const el = document.createElement('div')
  document.body.replaceChildren(el)
  await act(async () => { createRoot(el).render(<View />) })
  await wait()
  return el
}
const text = (el: Element, id: string) => el.querySelector(`[data-testid="${id}"]`)!.textContent
const doc = (title: string) => ({ title }) as unknown as Document

beforeEach(() => {
  installFakeChrome()
  get.mockReset()
  register<string>({ id: 't.src', route: () => '/T', partial: false, parse: (d) => d.title, cacheTtlMs: 10 * MIN })
})

describe('useSource', () => {
  it('shows a fresh cached copy without a request', async () => {
    await write('cache:t.src', { entries: { '[]': { value: 'cached', fetchedAt: Date.now() - MIN } } })
    const el = await render()
    expect(text(el, 'v')).toBe('cached')
    expect(get).not.toHaveBeenCalled()
    expect(el.textContent).toContain('Test · read 1 min ago')
  })

  it('reads a stale cache on open, and Refresh reads again whatever the age', async () => {
    await write('cache:t.src', { entries: { '[]': { value: 'old', fetchedAt: Date.now() - 30 * MIN } } })
    get.mockResolvedValueOnce({ ok: true, value: doc('new'), fetchedAt: Date.now() })
    const el = await render()
    expect(get).toHaveBeenCalledWith('/T', expect.objectContaining({ source: 't.src', priority: 'user' }))
    expect(text(el, 'v')).toBe('new')
    expect(text(el, 'stale')).toBe('false')
    get.mockResolvedValueOnce({ ok: true, value: doc('newer'), fetchedAt: Date.now() })
    await act(async () => { el.querySelector('button')!.click() })
    await wait()
    expect(get).toHaveBeenCalledTimes(2)
    expect(text(el, 'v')).toBe('newer')
  })

  it('keeps the last copy and says what failed', async () => {
    await write('cache:t.src', { entries: { '[]': { value: 'old', fetchedAt: Date.now() - 30 * MIN } } })
    get.mockResolvedValueOnce({ ok: false, error: { kind: 'session-expired' } })
    const el = await render()
    expect(text(el, 'v')).toBe('old')
    expect(text(el, 'stale')).toBe('true')
    expect(el.querySelector('[role="alert"]')!.textContent).toBe('Your FAP session ended. Sign in to FAP again, then retry.')
    expect(el.querySelector('button')!.textContent).toBe('Refresh')
  })

  it('follows a cache write from a background read', async () => {
    get.mockResolvedValueOnce({ ok: true, value: doc('first'), fetchedAt: Date.now() })
    const el = await render()
    expect(text(el, 'v')).toBe('first')
    await act(async () => { await write('cache:t.src', { entries: { '[]': { value: 'from background', fetchedAt: Date.now() + 1 } } }) })
    await wait()
    expect(text(el, 'v')).toBe('from background')
  })

  it('shows Reading on a disabled button while the read runs', async () => {
    let done: (v: unknown) => void = () => {}
    get.mockReturnValueOnce(new Promise((r) => { done = r }))
    const el = await render()
    const b = el.querySelector('button')!
    expect([b.textContent, b.disabled, b.getAttribute('aria-busy')]).toEqual(['Reading', true, 'true'])
    expect(el.textContent).toContain('Test · reading from FAP')
    await act(async () => { done({ ok: true, value: doc('x'), fetchedAt: Date.now() }) })
    await wait()
    expect(b.disabled).toBe(false)
  })
})
