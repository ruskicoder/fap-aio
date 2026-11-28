// Background refresh scheduling (info R8.1 to R8.5; design "BackgroundRefresher"): an alarm at the configured
// period (default 6 minutes, 1 to 6) asks the most recently focused FAP tab to run one refresh cycle. Nothing
// is scheduled while the setting is off; a tick is skipped while a 403 pause runs or after a challenge or an
// expired session, which the next FAP page load clears. The cycle itself runs in the tab (features/info).
import { read, update } from '../shared/storage/catalog'
import { BG_ALARM, BG_EMPTY, bgConfig } from '../shared/bg-refresh'
import { runOnFapTab } from './budget-handlers'
import { onTabReady } from './tabs'

/** Creates the alarm at the configured period, or clears it when background refresh is off (R8.1). */
export async function syncBgRefresh(): Promise<boolean> {
  const { on, periodMin } = bgConfig(await read('settings'))
  if (!on) { await chrome.alarms.clear(BG_ALARM); return false }
  const cur = await chrome.alarms.get(BG_ALARM)
  if (cur?.periodInMinutes !== periodMin) await chrome.alarms.create(BG_ALARM, { periodInMinutes: periodMin, delayInMinutes: periodMin })
  return true
}

export type BgTick = 'off' | 'paused' | 'stopped' | 'no-tab' | 'sent'

/** One alarm tick: route the cycle to a FAP tab unless the setting is off, a pause runs or reads are stopped. */
export async function bgRefreshTick(now = Date.now()): Promise<BgTick> {
  const { on } = bgConfig(await read('settings'))
  if (!on) { await chrome.alarms.clear(BG_ALARM); return 'off' }
  const s = { ...BG_EMPTY, ...((await read('bg')) ?? {}) }
  if (s.stopped) return 'stopped'
  if (s.pausedUntil > now) return 'paused'
  return (await runOnFapTab('bg-refresh')) ? 'sent' : 'no-tab'
}

/** A FAP page that finished loading ends a stop after a challenge or an expired session (R8.4, R8.5). */
export async function clearBgStop(): Promise<boolean> {
  let cleared = false
  const s = await read('bg')
  if (!s?.stopped) return false
  await update('bg', (old) => { cleared = !!old?.stopped; return { ...BG_EMPTY, ...old, stopped: null } })
  return cleared
}

export function installBgRefresh(): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'settings' in changes) void syncBgRefresh()
  })
  chrome.runtime.onStartup?.addListener(() => void syncBgRefresh())
  chrome.alarms.onAlarm.addListener((a) => { if (a.name === BG_ALARM) void bgRefreshTick() })
  onTabReady(async () => { await clearBgStop() })
  void syncBgRefresh()
}
