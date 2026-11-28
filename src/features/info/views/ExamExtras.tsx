// The info module's exams overview inside Schedule, Exams (info R6.1 to R6.3): a Resit tag on 2NDFE and
// 2NDPE, a link to the course's grade status, and "Refresh mark sheet" once the grade publication date has
// passed. The publication date itself is the card's Results line.
import { useState } from 'react'
import { peek, read } from '../../../content/fap/registry'
import { errorText } from '../../../content/panel/errors'
import { panelRouter } from '../../../content/panel/host'
import { Tag } from '../../scheduler/views/common'
import type { Exam } from '../../scheduler/types'
import { GRADES_MARK_SHEET, GRADES_TERM_COURSES } from '../../grades/sources'
import { coursesState, loadCourses } from '../../grades/courses'
import type { CourseRef, MarkSheet, TermCourses } from '../../grades/types'

const small = 'inline-flex h-7 items-center rounded border border-gray-300 px-2.5 text-xs hover:bg-gray-100 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'

export const isResit = (e: Exam) => e.type === '2NDFE' || e.type === '2NDPE'
/** The publication date is a date and today or earlier (Vietnam time). */
export const resultsDue = (e: Exam, today: string) => !!e.publishDate && /^\d{4}-\d{2}-\d{2}$/.test(e.publishDate) && e.publishDate <= today

const byCode = (list: CourseRef[], code: string) => list.find((c) => c.code?.toUpperCase() === code.toUpperCase()) ?? null

/** The current term's course for an exam code, from FAP's grade page (cache first). */
export async function courseFor(code: string, opts: { read?: boolean } = {}): Promise<CourseRef | null | { error: string }> {
  const cached = await peek<TermCourses>(GRADES_TERM_COURSES)
  const hit = cached ? byCode(cached.value.courses, code) : null
  if (hit || !opts.read) return hit
  const r = await read<TermCourses>(GRADES_TERM_COURSES, {}, { priority: 'user' })
  if (!r.ok) return { error: errorText(r.error) }
  return byCode(r.value.courses, code)
}

/** Reads the course's mark sheet again, whatever its cache age, and updates Grades, Courses (R6.3). */
export async function refreshMarkSheet(code: string): Promise<{ ok: boolean; text: string }> {
  const ref = await courseFor(code, { read: true })
  if (ref && 'error' in ref) return { ok: false, text: ref.error }
  if (!ref) return { ok: false, text: `${code} is not on FAP's grade page for this term.` }
  const s = await read<MarkSheet>(GRADES_MARK_SHEET, { termId: ref.termId, courseId: ref.id }, { force: true, priority: 'user' })
  if (!s.ok) return { ok: false, text: errorText(s.error) }
  // Courses already on screen take the new sheet from the cache; otherwise Courses reads it when opened.
  if (coursesState().rows.length) await loadCourses()
  const avg = s.value.summary.average
  return { ok: true, text: avg !== null ? `Mark sheet read: average ${avg.toFixed(1)}.` : 'Mark sheet read; FAP shows no average yet.' }
}

export function ExamTags({ exam }: { exam: Exam; today: string }) {
  return isResit(exam) ? <Tag tint="amber">Resit</Tag> : null
}

export function ExamFooter({ exam, today }: { exam: Exam; today: string }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const openGrades = async () => {
    const ref = await courseFor(exam.code)
    panelRouter?.go(ref && !('error' in ref) ? { tab: 'grades', sub: 'courses', params: { courseId: ref.id } } : { tab: 'grades', sub: 'courses' })
  }
  const refresh = async () => {
    setBusy(true)
    setMsg(null)
    setMsg(await refreshMarkSheet(exam.code))
    setBusy(false)
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <button type="button" className={small} aria-label={`Grade status of ${exam.code}`} onClick={() => void openGrades()}>Grade status</button>
      {resultsDue(exam, today) && (
        <button type="button" className={small} disabled={busy} aria-busy={busy} aria-label={`Refresh the mark sheet of ${exam.code}`} onClick={() => void refresh()}>{busy ? 'Reading' : 'Refresh mark sheet'}</button>
      )}
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`w-full text-xs ${msg.ok ? 'text-gray-700' : 'text-red-800'}`}>{msg.text}</p>}
    </div>
  )
}
