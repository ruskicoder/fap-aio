// On-demand reads per view (info R1.4, R8.6; design "Views"): `useSource(id)` shows the cached copy at once,
// reads the source on open when its cache is older than its lifetime (independent of background refresh),
// follows cache writes from background reads, and offers a forced refresh. `SourceBar` is the shared "read
// N min ago" line with the Refresh button.
import { useCallback, useEffect, useRef, useState } from 'react'
import { paramKey, peek, read, sources, type Params } from '../fap/registry'
import { subscribe } from '../../shared/storage/catalog'
import { errorText } from './errors'
import { ago } from './StatusStrip'

export interface SourceState<T> {
  data: T | null
  /** When the shown copy was read from FAP. */
  fetchedAt: number | null
  loading: boolean
  error: string | null
  /** The shown copy is older than the source's cache lifetime. */
  stale: boolean
  /** Reads FAP again, whatever the cache age. */
  refresh: () => Promise<void>
}

/** The params back from their cache key, so effects depend on a string, not on the caller's object. */
const paramsOf = (key: string): Params => Object.fromEntries(JSON.parse(key) as [string, string][])

export function useSource<T>(id: string, params: Params = {}): SourceState<T> {
  const key = paramKey(params)
  const [st, setSt] = useState<{ data: T | null; fetchedAt: number | null; loading: boolean; error: string | null }>({ data: null, fetchedAt: null, loading: true, error: null })
  const live = useRef(true)

  const load = useCallback(async (force: boolean) => {
    setSt((s) => ({ ...s, loading: true, error: null }))
    try {
      const r = await read<T>(id, paramsOf(key), { force, priority: 'user' })
      if (!live.current) return
      if (r.ok) setSt({ data: r.value, fetchedAt: r.fetchedAt, loading: false, error: null })
      else setSt((s) => ({ ...s, loading: false, error: errorText(r.error) }))
    } catch (e) {
      if (live.current) setSt((s) => ({ ...s, loading: false, error: `The data could not be read: ${e instanceof Error ? e.message : String(e)}` }))
    }
  }, [id, key])

  useEffect(() => {
    live.current = true
    void peek<T>(id, paramsOf(key)).then((c) => { if (live.current && c) setSt((s) => (s.data === null ? { ...s, data: c.value, fetchedAt: c.fetchedAt } : s)) }, () => undefined)
    void load(false)
    const off = subscribe(`cache:${id}`, (d) => {
      const e = d?.entries[key]
      if (e && live.current) setSt((s) => (e.fetchedAt === s.fetchedAt ? s : { ...s, data: e.value as T, fetchedAt: e.fetchedAt }))
    })
    return () => { live.current = false; off() }
  }, [id, key, load])

  const refresh = useCallback(() => load(true), [load])
  const ttl = sources().find((s) => s.id === id)?.cacheTtlMs ?? Infinity
  return { ...st, stale: st.fetchedAt !== null && Date.now() - st.fetchedAt > ttl, refresh }
}

const button = 'inline-flex h-8 shrink-0 items-center rounded border border-gray-300 px-3 text-sm hover:bg-gray-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'

/** "Read 5 min ago" (or the given text) and Refresh; a read in progress shows "Reading" on the button (R1.4). */
export function SourceBar({ state, text, label = 'Refresh' }: { state: Pick<SourceState<unknown>, 'fetchedAt' | 'loading' | 'refresh'>; text?: string; label?: string }) {
  const stamp = state.fetchedAt ? `read ${ago(state.fetchedAt)}` : state.loading ? 'reading from FAP' : 'not read yet'
  return (
    <div className="flex items-center gap-2 px-3 pb-1 pt-2.5">
      <p className="min-w-0 flex-1 text-xs text-gray-600">{text ? `${text} · ${stamp}` : stamp.charAt(0).toUpperCase() + stamp.slice(1)}</p>
      <button type="button" className={button} disabled={state.loading} aria-busy={state.loading} onClick={() => void state.refresh()}>{state.loading ? 'Reading' : label}</button>
    </div>
  )
}
