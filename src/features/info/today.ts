// Info Today providers (panel-ux R3.1; info R1.2, R1.3): attendance at risk, important news and Coursera
// before the final exam, each from cached pages; a Refresh reads their sources through the registry and the
// request budget. Each item opens the section that holds it.
import { peek, read } from '../../content/fap/registry'
import { errorText } from '../../content/panel/errors'
import { TODAY_ORDER, registerTodayProvider, type TodayItem } from '../../content/panel/today/providers'
import { todayVn } from '../../shared/dates'
import type { Route } from '../../shared/panel-state'
import { attendanceState, leftText, loadAttendance, RISK_TEXT } from '../grades/attendance'
import { labelName } from '../grades/record-model'
import { syncExams } from '../scheduler/sync'
import { currentRisks, type CourseRisk } from './attendance'
import { ATTENDANCE_LINK, courseraWarnings, newsWorthAlert } from './alerts'
import type { CourseraWarning } from './analyze'
import { newsFeed, type ClassifiedNews } from './news-feed'
import { INFO_ATTENDANCE_COURSES, INFO_NEWS } from './sources'


export function attendanceItems(risks: CourseRisk[]): TodayItem[] {
  return risks.filter((r) => r.risk.level !== 'safe').map((r) => ({
    id: `attendance:${r.ref.id}`,
    title: r.ref.code ? `${r.ref.code} · ${labelName(r.ref.label)}` : r.ref.label,
    detail: `${r.risk.absent} of ${r.risk.allowed} allowed absences used · ${leftText(r.risk)}`,
    tone: r.risk.level === 'warning' ? 'warning' : 'danger',
    when: RISK_TEXT[r.risk.level],
    link: ATTENDANCE_LINK,
  }))
}

const dayDiff = (iso: string, today: string) => Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
const inDays = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`)

/** Unread P1 news that meet the alert rule (R7.7), newest first. */
export function newsItems(list: ClassifiedNews[], now: number): TodayItem[] {
  const today = todayVn(now)
  return list.filter((n) => !n.seen && newsWorthAlert(n.item, n.cls, now)).map((n) => {
    const left = n.cls.deadline ? dayDiff(n.cls.deadline, today) : null
    return {
      id: `news:${n.item.id}`,
      title: n.item.title,
      detail: n.cls.deadline ? `Deadline ${n.cls.deadline.slice(8, 10)}/${n.cls.deadline.slice(5, 7)}/${n.cls.deadline.slice(0, 4)}` : 'Important for you',
      tone: left !== null && left >= 0 && left <= 3 ? 'danger' : 'warning',
      when: left !== null && left >= 0 ? inDays(left) : 'new',
      link: { tab: 'info', sub: 'news', params: { id: n.item.id } },
    } satisfies TodayItem
  })
}

export function courseraItems(warnings: CourseraWarning[]): TodayItem[] {
  return warnings.map((w) => ({
    id: `coursera:${w.courseId}`,
    title: `${w.code}: finish the Coursera courses`,
    detail: `Before the final exam on ${w.feDate.slice(8, 10)}/${w.feDate.slice(5, 7)}; a late completion invalidates the exam score.`,
    tone: w.daysLeft <= 7 ? 'danger' : 'warning',
    when: inDays(w.daysLeft),
    link: courseraLink,
  }))
}
const courseraLink: Route = { tab: 'schedule', sub: 'exams' }

const fail = (text: string | null) => (text ? { ok: false, text } : { ok: true })

export function registerInfoToday(): void {
  registerTodayProvider({
    id: 'attendanceRisk', order: TODAY_ORDER.attendanceRisk, label: 'Attendance at risk', attention: true,
    keys: ['cache:grades.attendance', 'cache:grades.attendanceTerm'],
    items: async () => attendanceItems(await currentRisks()),
    refresh: async () => { await loadAttendance(); return fail(attendanceState().error) },
    syncedAt: async () => (await peek(INFO_ATTENDANCE_COURSES))?.fetchedAt ?? null,
  })
  registerTodayProvider({
    id: 'newsP1', order: TODAY_ORDER.newsP1, label: 'Important news', attention: true,
    keys: ['cache:info.news', 'cache:info.newsDetail', 'info.state', 'info.user'],
    items: async ({ now }) => newsItems((await newsFeed()).list, now),
    refresh: async () => { const r = await read(INFO_NEWS, {}, { priority: 'user' }); return r.ok ? { ok: true } : { ok: false, text: errorText(r.error) } },
    syncedAt: async () => (await peek(INFO_NEWS))?.fetchedAt ?? null,
  })
  registerTodayProvider({
    id: 'courseraDue', order: TODAY_ORDER.courseraDue, label: 'Coursera before the final exam', attention: true,
    keys: ['exams', 'cache:grades.termCourses', 'info.user'],
    items: async ({ now }) => courseraItems(await courseraWarnings(now)),
    refresh: async () => { const r = await syncExams(); return r.ok ? { ok: true } : { ok: false, text: errorText(r.error) } },
  })
}
