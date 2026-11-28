// Info and alerts settings (info R8.1, R8.2, R9.1, R9.2; platform R1.3; panel-ux R8.1): background refresh (on
// by default, every 6 minutes, 1 to 6) and browser notifications per alert kind, off by default; turning one
// on asks for the `notifications` permission first. Only kinds that are produced today are listed.
import { createElement, useEffect, useId, useState, type FormEvent } from 'react'
import { subscribe, update } from '../../shared/storage/catalog'
import { readInfoUser } from './lecturers'
import { normTitle } from './news'
import type { AlertKind } from '../../shared/alerts'
import { registerSetting } from '../../content/panel/settings/registry'
import { PermissionToggle } from '../../content/panel/settings/permission-toggle'
import { BG_DEFAULT_PERIOD, BG_KEYS } from '../../shared/bg-refresh'

export const NOTIFY_KINDS: { kind: AlertKind; label: string; description: string }[] = [
  { kind: 'grade', label: 'Notify grade warnings', description: 'A browser notification when a course is failing or its goal falls out of reach.' },
  { kind: 'coursera', label: 'Notify Coursera deadlines', description: 'A browser notification when Coursera courses are due before a final exam.' },
  { kind: 'attendance', label: 'Notify attendance risk', description: 'A browser notification when a course has one absence left, none left, or is over the limit.' },
  { kind: 'news', label: 'Notify important news', description: 'A browser notification for important FAP news: a deadline within 14 days, exam eligibility, your subjects, or posted in the last 3 days.' },
]

export function NotifyToggle({ kind }: { kind: AlertKind }) {
  return createElement(PermissionToggle, { settingKey: `alerts.notify.${kind}`, reason: 'Show alerts as browser notifications.' })
}

/** Saves the watch keywords (R7.9): trimmed, at most 40 characters each, no repeats once normalized, at most 30. */
export function setWatchKeywords(list: string[]) {
  const seen = new Set<string>()
  const clean = list.map((k) => k.trim().slice(0, 40)).filter((k) => {
    const n = normTitle(k)
    if (!n || seen.has(n)) return false
    seen.add(n)
    return true
  }).slice(0, 30)
  return update('info.user', (old) => ({ lecturerNotes: {}, courseraDone: {}, ...old, watchKeywords: clean }))
}

const field = 'h-control min-w-0 flex-1 rounded border border-gray-300 bg-white px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'
const small = 'inline-flex h-control items-center rounded border border-gray-300 px-3 text-sm hover:bg-gray-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'

/** Watch keywords in Settings: add one at a time, remove each; stored in `info.user` (R7.9). */
export function WatchKeywords() {
  const [list, setList] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const id = useId()
  useEffect(() => {
    void readInfoUser().then((u) => setList(u.watchKeywords))
    return subscribe('info.user', (u) => setList(u?.watchKeywords ?? []))
  }, [])
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!draft.trim()) return
    void setWatchKeywords([...list, draft]).then(() => setDraft(''))
  }
  return createElement('div', { className: 'mt-1.5' },
    createElement('form', { className: 'flex gap-2', onSubmit: add },
      createElement('input', { id, className: field, value: draft, maxLength: 40, 'aria-label': 'New watch keyword', placeholder: 'For example: hoc bong', onChange: (e: { target: { value: string } }) => setDraft(e.target.value) }),
      createElement('button', { type: 'submit', className: small, disabled: !draft.trim() }, 'Add')),
    list.length
      ? createElement('ul', { className: 'mt-1.5 flex flex-wrap gap-1.5', 'aria-label': 'Watch keywords' }, list.map((k) => createElement('li', { key: k, className: 'inline-flex items-center gap-1 rounded-full border border-gray-300 py-0.5 pl-2.5 pr-1 text-xs' },
        k,
        createElement('button', { type: 'button', className: 'inline-flex h-6 w-6 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500', 'aria-label': `Remove ${k}`, onClick: () => void setWatchKeywords(list.filter((x) => x !== k)) }, '\u00d7'))))
      : createElement('p', { className: 'mt-1 text-xs text-gray-600' }, 'No keywords: only the built-in rules mark news as important.'))
}

export function registerInfoSettings(): void {
  registerSetting<boolean>({
    key: BG_KEYS.enabled, section: 'info', type: 'toggle', default: true,
    label: 'Background refresh', description: 'While a FAP tab is open, reads notifications, news, exams and attendance now and then, at most 6 requests each time.',
  })
  registerSetting<number>({
    key: BG_KEYS.period, section: 'info', type: 'number', default: BG_DEFAULT_PERIOD, min: 1, max: 6, step: 1,
    validate: (v) => (Number.isInteger(v) && v >= 1 && v <= 6 ? null : 'Enter whole minutes from 1 to 6.'),
    label: 'Background refresh interval (minutes)', description: 'Minutes between refreshes; each refresh counts against the FAP request budget.',
  })
  registerSetting<null>({
    key: 'info.watchKeywords', section: 'info', type: 'custom', default: null, transfer: false,
    label: 'Watch keywords', description: 'News whose title holds one of these words counts as important. Case and accents do not matter: "hoc bong" matches "Học bổng".',
    component: () => createElement(WatchKeywords),
  })
  for (const k of NOTIFY_KINDS) {
    registerSetting<boolean>({
      key: `alerts.notify.${k.kind}`, section: 'info', type: 'custom', default: false,
      label: k.label, description: k.description,
      component: () => createElement(NotifyToggle, { kind: k.kind }),
    })
  }
}
