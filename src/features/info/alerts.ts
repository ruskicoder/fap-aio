// Info alerts (info R4.4, R7.7, R7.8, R9.1 to R9.3): attendance level changes, important P1 news and Coursera
// before the FE, pushed to the inbox with the dedupe key `${kind}|${itemId}|${level}`. Clicks open the panel
// on the related section. Each check reads cached pages only and runs whenever its sources change: the
// attendance of the current term's courses and the first news page with its details (INF-1.2), the term
// courses and the synced exams for Coursera.
import { peek } from '../../content/fap/registry'
import { alerts } from '../../content/panel/inbox/store'
import { dataClient } from '../../content/data-client'
import { read, subscribe } from '../../shared/storage/catalog'
import { todayVn } from '../../shared/dates'
import type { Route } from '../../shared/panel-state'
import { GRADES_TERM_COURSES } from '../grades/sources'
import type { TermCourses } from '../grades/types'
import { courseraDue, type AttendanceRisk, type CourseraWarning } from './analyze'
import { readInfoUser } from './lecturers'
import { normTitle, type NewsClass } from './news'
import { currentRisks } from './attendance'
import { newsFeed } from './news-feed'
import { INFO_ATTENDANCE, INFO_ATTENDANCE_COURSES, INFO_NEWS, INFO_NEWS_DETAIL } from './sources'

export const dedupeKey = (kind: string, itemId: string, level: string) => `${kind}|${itemId}|${level}`
/** Where an attendance alert opens: the Grades attendance view, which lists every course of the term. */
export const ATTENDANCE_LINK: Route = { tab: 'grades', sub: 'attendance' }
const LEVEL_TEXT = { warning: 'one absence left', 'last-chance': 'no absence left', failed: 'over the absence limit' } as const

/** One alert per course and level once it is warning or worse (R4.4). */
export async function alertAttendance(courses: { courseId: string; code: string; risk: AttendanceRisk }[], link: Route = ATTENDANCE_LINK): Promise<number> {
  let n = 0
  for (const c of courses) {
    if (c.risk.level === 'safe') continue
    const added = await alerts.push({
      kind: 'attendance', title: `${c.code}: ${LEVEL_TEXT[c.risk.level]}`,
      detail: `${c.risk.absent} absences of ${c.risk.allowed} allowed (${c.risk.minPercent}% attendance needed).`,
      link, dedupeKey: dedupeKey('attendance', c.courseId, c.risk.level),
    })
    if (added) n++
  }
  return n
}

export interface NewsItemRef { id: string; title: string; createdAt: string }

/**
 * P1 news alerts (R7.7, news convention step 4): P1 after personalization and one of a deadline within
 * 14 days, exam eligibility, the student's own subject code, or posted within the last 3 days. Hidden
 * (staff-only) items never alert.
 */
export function newsWorthAlert(item: NewsItemRef, c: NewsClass, now = Date.now()): boolean {
  if (c.hidden || c.priority !== 'P1') return false
  const today = Date.parse(`${todayVn(now)}T00:00:00Z`)
  const days = (iso: string) => (Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - today) / 86_400_000
  return (c.deadline !== null && days(c.deadline) >= 0 && days(c.deadline) <= 14)
    || c.families.includes('exam-eligibility')
    || c.personal.some((p) => p.startsWith('subject:'))
    || (days(item.createdAt) >= -3 && days(item.createdAt) <= 0)
}

export async function alertNews(items: { item: NewsItemRef; cls: NewsClass }[], now = Date.now()): Promise<number> {
  // A repost carries a new id: the same normalized title alerted within 30 days is not alerted again (R7.8).
  const alerted = new Set(((await read('alerts'))?.items ?? []).filter((a) => a.kind === 'news' && now - a.at <= 30 * 86_400_000).map((a) => normTitle(a.title)))
  let n = 0
  for (const { item, cls } of items) {
    if (!newsWorthAlert(item, cls, now) || alerted.has(normTitle(item.title))) continue
    const added = await alerts.push({
      kind: 'news', title: item.title, detail: cls.deadline ? `Deadline ${cls.deadline}.` : undefined,
      link: { tab: 'info', sub: 'news', params: { id: item.id } }, dedupeKey: dedupeKey('news', item.id, cls.priority),
    })
    if (added) { n++; alerted.add(normTitle(item.title)) }
  }
  return n
}

export async function alertCoursera(warnings: CourseraWarning[]): Promise<number> {
  let n = 0
  for (const w of warnings) {
    const added = await alerts.push({
      kind: 'coursera', title: `Finish the Coursera courses for ${w.code} before the final exam`,
      detail: `The final exam is on ${w.feDate}, in ${w.daysLeft} ${w.daysLeft === 1 ? 'day' : 'days'}. A late completion invalidates the exam score.`,
      link: { tab: 'schedule', sub: 'exams' }, dedupeKey: dedupeKey('coursera', w.courseId, w.feDate),
    })
    if (added) n++
  }
  return n
}

/** Coursera warnings from cached pages only (no FAP request): the term courses, the synced exams, the rubric. */
export async function courseraWarnings(now = Date.now()): Promise<CourseraWarning[]> {
  const tc = await peek<TermCourses>(GRADES_TERM_COURSES)
  const exams = (await read('exams'))?.exams ?? []
  if (!tc || !exams.length) return []
  const courses = tc.value.courses.map((c) => ({ courseId: c.id, code: c.code }))
  const codes = [...new Set(courses.map((c) => c.code).filter((c): c is string => !!c))]
  const r = codes.length ? await dataClient().rules(codes) : null
  const rules = r?.ok ? r.value.subjects : {}
  const done = (await readInfoUser()).courseraDone
  return courseraDue(courses, exams, rules, done, now)
}

export async function checkCoursera(now = Date.now()): Promise<number> {
  return alertCoursera(await courseraWarnings(now))
}

/** Attendance check from cached pages only: each current-term course at warning or worse, once per level (R4.4). */
export async function checkAttendance(rules?: Parameters<typeof currentRisks>[0]): Promise<number> {
  const risks = await currentRisks(rules)
  return alertAttendance(risks.map((r) => ({ courseId: r.ref.id, code: r.ref.code ?? r.attendance.code, risk: r.risk })))
}

/** News check from cached pages only: the classified first page through the P1 alert rule (R7.7). */
export async function checkNews(now = Date.now()): Promise<number> {
  const feed = await newsFeed()
  return alertNews(feed.list.map((n) => ({ item: n.item, cls: n.cls })), now)
}

let wired = false
/** Runs the Coursera, attendance and news checks now and whenever their sources change. */
export function wireInfoAlerts(): void {
  if (wired) return
  wired = true
  const coursera = () => void checkCoursera().catch(() => 0)
  const attendance = () => void checkAttendance().catch(() => 0)
  const news = () => void checkNews().catch(() => 0)
  coursera()
  attendance()
  news()
  subscribe('exams', coursera)
  subscribe(`cache:${GRADES_TERM_COURSES}`, coursera)
  subscribe(`cache:${INFO_ATTENDANCE}`, attendance)
  subscribe(`cache:${INFO_ATTENDANCE_COURSES}`, attendance)
  subscribe(`cache:${INFO_NEWS}`, news)
  subscribe(`cache:${INFO_NEWS_DETAIL}`, news)
  subscribe('info.user', news)
}
