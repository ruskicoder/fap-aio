// Info, Status (info R5.1 to R5.4, R4.3, R1.4): the current term's courses with the grades module's status,
// average and effective goal, the attendance and its risk, Coursera items with a "completed" tick and the
// warning before the final exam, then FAP's unread state and latest notifications with their links, and how
// the background refresh is doing.
import { useEffect, useRef, useState } from 'react'
import { panelRouter } from '../../../content/panel/host'
import { registerRefresh } from '../../../content/panel/keys'
import { ago } from '../../../content/panel/StatusStrip'
import { SourceBar, useSource } from '../../../content/panel/use-source'
import { useStore } from '../../../content/panel/use-store'
import type { Route } from '../../../shared/panel-state'
import { BG_EMPTY, bgConfig } from '../../../shared/bg-refresh'
import { Empty, Message, Tag, button, dayLabel } from '../../scheduler/views/common'
import { useCourses, type CourseRow } from '../../grades/courses'
import { absenceInfo, leftText, useAttendanceEntries, type AttendanceEntry } from '../../grades/attendance'
import { AbsenceChip } from '../../grades/views/AttendanceView'
import { averageText, loadCoursesAndAttendance, statusTag } from '../../grades/views/CoursesView'
import { TIERS } from '../../grades/engine/predict'
import { courseraWarnings } from '../alerts'
import type { CourseraWarning } from '../analyze'
import { readInfoUser, setCourseraDone } from '../lecturers'
import { INFO_BELL, INFO_UNREAD } from '../sources'
import type { Notice, Unread } from '../types'

const TIER_LABELS = { pass: 'Pass', fair: 'Fair', good: 'Good', excellent: 'Excellent' } as const
const heading = 'px-3 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500'
const link = 'font-medium text-orange-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'
const textButton = 'inline-flex h-6 items-center rounded px-1.5 text-xs font-medium text-orange-700 hover:bg-orange-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'

function routeId(r: Route | undefined): string | null {
  return r && 'tab' in r && r.tab === 'info' && 'params' in r ? r.params?.id ?? null : null
}
function useRouteId(): string | null {
  const [id, setId] = useState(() => routeId(panelRouter?.current()))
  useEffect(() => panelRouter?.subscribe((r) => setId(routeId(r))), [])
  return id
}

function CourseStatus({ row, att, done, warning, focused }: { row: CourseRow; att: AttendanceEntry | undefined; done: boolean; warning: CourseraWarning | undefined; focused: boolean }) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => { if (focused) ref.current?.scrollIntoView?.({ block: 'nearest' }) }, [focused])
  const st = statusTag(row.prediction)
  const avg = averageText(row.prediction)
  const info = absenceInfo(att?.sheet?.counts, row.rule?.attendance.minPercent ?? null)
  const coursera = row.rule?.coursera.required === true
  const code = row.ref.code ?? row.name
  return (
    <li ref={ref} data-status-course={row.ref.id} className={`mx-3 my-1.5 rounded-lg border bg-white px-2.5 py-2 ${focused ? 'border-orange-500 ring-1 ring-orange-500' : 'border-gray-200'}`}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 break-words text-[13px] font-medium leading-snug">{row.ref.code ? `${row.ref.code} · ${row.name}` : row.name}<Tag tint={st.tint}>{st.text}</Tag></p>
        <button type="button" className={textButton} aria-label={`Grade details for ${code}`} onClick={() => panelRouter?.go({ tab: 'grades', sub: 'courses', params: { courseId: row.ref.id } })}>Grades</button>
      </div>
      <p className="mt-0.5 flex flex-wrap gap-x-3 break-words text-xs leading-relaxed text-gray-600">
        <span><b className="font-medium text-gray-900">Average:</b> {avg ?? 'no marks yet'}</span>
        {row.target && <span><b className="font-medium text-gray-900">Goal:</b> {TIER_LABELS[row.goal]} {TIERS[row.goal]}{row.target.from === 'gpa' ? `, raised to ${row.target.effective.toFixed(1)} by the GPA goal` : ''}</span>}
        {info
          ? <span><b className="font-medium text-gray-900">Attendance:</b> <AbsenceChip info={info} /> {leftText(info.risk)}</span>
          : <span><b className="font-medium text-gray-900">Attendance:</b> {att?.error ? `not read: ${att.error}` : 'not read yet'}</span>}
      </p>
      {coursera && (
        <div className="mt-1.5 rounded bg-gray-50 px-2 py-1.5 text-xs text-gray-700">
          <label className="inline-flex min-h-6 items-center gap-2 font-medium text-gray-900">
            <input type="checkbox" className="h-4 w-4 accent-orange-600" checked={done} onChange={(e) => void setCourseraDone(row.ref.id, e.target.checked)} />
            Coursera courses completed
          </label>
          <p className="mt-0.5">The syllabus requires its Coursera courses, finished before the final exam.</p>
          {warning && !done && <p role="note" className="mt-0.5 font-medium text-amber-900">Final exam {dayLabel(warning.feDate)}, {warning.daysLeft === 0 ? 'today' : warning.daysLeft === 1 ? 'tomorrow' : `in ${warning.daysLeft} days`}: finish Coursera first, or the exam score does not count.</p>}
        </div>
      )}
    </li>
  )
}

function NoticeRow({ n }: { n: Notice }) {
  const title = n.title || 'FAP notification'
  return (
    <li className="flex items-baseline gap-2 border-b border-gray-100 px-3 py-1.5 text-xs last:border-b-0">
      {!n.isRead && <span aria-hidden="true" className="inline-block h-2 w-2 shrink-0 rounded-full bg-orange-600" />}
      <span className={`min-w-0 flex-1 break-words ${n.isRead ? 'text-gray-700' : 'font-semibold text-gray-900'}`}>
        {n.linkUrl ? <a className={link} href={n.linkUrl} target="_blank" rel="noopener noreferrer">{title}</a> : title}
        {!n.isRead && <span className="sr-only"> (unread)</span>}
      </span>
      {n.time && <span className="shrink-0 text-gray-500">{n.time}</span>}
    </li>
  )
}

function BackgroundLine() {
  const bg = useStore('bg').data
  const settings = useStore('settings').data
  const cfg = bgConfig(settings)
  const s = { ...BG_EMPTY, ...(bg ?? {}) }
  const state = !cfg.on ? 'off (Settings, Info and alerts)' : `on, every ${cfg.periodMin} min`
  return (
    <p className="px-3 pt-3 text-[11px] text-gray-500">
      Background refresh: {state}{cfg.on && s.lastRunAt ? `. Last run ${ago(s.lastRunAt)}: ${s.lastResult ?? ''}` : cfg.on ? '. It runs while a FAP tab is open.' : '.'}
    </p>
  )
}

export function StatusView() {
  const focusId = useRouteId()
  const st = useCourses()
  const att = useAttendanceEntries()
  const unread = useSource<Unread>(INFO_UNREAD)
  const bell = useSource<Notice[]>(INFO_BELL)
  const [done, setDone] = useState<Record<string, boolean>>({})
  const [warnings, setWarnings] = useState<CourseraWarning[]>([])
  const user = useStore('info.user').data
  const exams = useStore('exams').data
  useEffect(() => { void loadCoursesAndAttendance() }, [])
  useEffect(() => { void readInfoUser().then((u) => setDone(u.courseraDone)) }, [user])
  useEffect(() => { void courseraWarnings().then(setWarnings, () => setWarnings([])) }, [user, exams, st.rows])
  useEffect(() => registerRefresh('info/status', () => { void loadCoursesAndAttendance(true); void unread.refresh(); void bell.refresh() }), [unread.refresh, bell.refresh])
  const notices = bell.data ?? []
  return (
    <div className="pb-3">
      <h3 className={heading}>Courses this term</h3>
      <div className="flex items-center gap-2 px-3 pb-1 pt-1">
        <p className="min-w-0 flex-1 text-xs text-gray-600">{[st.term, st.fetchedAt ? `read ${ago(st.fetchedAt)}` : null].filter(Boolean).join(' · ') || 'Current term'}</p>
        <button type="button" className={button} disabled={st.loading} aria-busy={st.loading} onClick={() => void loadCoursesAndAttendance(true)}>{st.loading ? 'Reading' : 'Refresh'}</button>
      </div>
      {st.error && <div className="px-3"><Message tone="error">{st.error}</Message></div>}
      {!st.loading && !st.error && st.rows.length === 0 && (
        <Empty title="No courses this term yet">
          <button type="button" className={button} onClick={() => void loadCoursesAndAttendance(true)}>Read courses from FAP</button>
        </Empty>
      )}
      <ul aria-label="Course status" className="m-0 list-none p-0">
        {st.rows.map((r) => <CourseStatus key={r.ref.id} row={r} att={att.get(r.ref.id)} done={!!done[r.ref.id] || (!!r.ref.code && !!done[r.ref.code])} warning={warnings.find((w) => w.courseId === r.ref.id)} focused={r.ref.id === focusId} />)}
      </ul>

      <h3 className={heading}>FAP notifications</h3>
      <SourceBar state={{ fetchedAt: bell.fetchedAt, loading: bell.loading || unread.loading, refresh: async () => { await Promise.all([unread.refresh(), bell.refresh()]) } }}
        text={unread.data ? (unread.data.hasUnread ? 'You have unread notifications' : 'No unread notifications') : 'Unread state not read yet'} />
      {(bell.error || unread.error) && <div className="px-3"><Message tone="error">{bell.error ?? unread.error}</Message></div>}
      {notices.length > 0
        ? <ul aria-label="Latest FAP notifications" className="m-0 mx-3 list-none rounded-lg border border-gray-200 p-0">{notices.map((n) => <NoticeRow key={n.id} n={n} />)}</ul>
        : !bell.loading && <p className="px-3 py-1 text-xs text-gray-600">No notifications on FAP's bell list.</p>}
      <p className="px-3 pt-1 text-[11px] text-gray-500">Mark notifications read on FAP's own bell; FAP-AIO only reads them.</p>
      <BackgroundLine />
    </div>
  )
}
