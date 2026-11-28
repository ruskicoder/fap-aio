// Background refresh settings and state shared by the service worker and the FAP tab (info R8.1 to R8.5;
// design "BackgroundRefresher"). The setting keys live in the `settings` store; a missing key means the default.
import type { SettingsMap } from './settings'

export const BG_KEYS = { enabled: 'background.enabled', period: 'background.periodMin' } as const
export const BG_DEFAULT_PERIOD = 6
export const BG_ALARM = 'bg-refresh'

/** On by default (R8.1); the period is whole minutes from 1 to 6, 6 by default (R8.2). */
export function bgConfig(s: SettingsMap | null | undefined): { on: boolean; periodMin: number } {
  const n = Number(s?.[BG_KEYS.period])
  return { on: s?.[BG_KEYS.enabled] !== false, periodMin: Number.isInteger(n) && n >= 1 && n <= 6 ? n : BG_DEFAULT_PERIOD }
}

/**
 * The `bg` store. `pausedUntil` is set for 15 minutes after a 403 (R8.4); `stopped` after a Cloudflare
 * challenge or an expired session, cleared by the next FAP page load (R8.4, R8.5); `cursor` is the
 * round-robin position in the current term's attendance courses.
 */
export interface BgState {
  pausedUntil: number
  stopped: null | 'challenge' | 'session-expired' | 'feedback-required'
  cursor: number
  lastRunAt: number | null
  /** When the last cycle's last FAP request ended (design `lastFapRequestAt`). */
  lastRequestAt: number | null
  lastRequests: number
  /** What the last cycle did, in words, for the Status view. */
  lastResult: string | null
}

export const BG_EMPTY: BgState = { pausedUntil: 0, stopped: null, cursor: 0, lastRunAt: null, lastRequestAt: null, lastRequests: 0, lastResult: null }

declare module './storage/catalog' {
  interface StoreMap { bg: BgState }
}
