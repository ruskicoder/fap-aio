// Info and alerts settings (info R8.1, R8.2, R9.1, R9.2; platform R1.3; panel-ux R8.1): background refresh (on
// by default, every 6 minutes, 1 to 6) and browser notifications per alert kind, off by default; turning one
// on asks for the `notifications` permission first. Only kinds that are produced today are listed.
import { createElement } from 'react'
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
  for (const k of NOTIFY_KINDS) {
    registerSetting<boolean>({
      key: `alerts.notify.${k.kind}`, section: 'info', type: 'custom', default: false,
      label: k.label, description: k.description,
      component: () => createElement(NotifyToggle, { kind: k.kind }),
    })
  }
}
