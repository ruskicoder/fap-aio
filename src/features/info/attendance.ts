// Attendance in the info module (info R3.1, R4.1 to R4.5; INF-1.2). The GRD-7.4 sources and parser read each
// course's sessions from /Report/Attendance; this module turns a sheet into the design's CourseAttendance,
// computes the risk of each current-term course and yields lecturer sightings. It reads cached pages only.
import { peek } from '../../content/fap/registry'
import { read as readStore } from '../../shared/storage/catalog'
import { dataClient } from '../../content/data-client'
import { fromDmy } from '../../shared/dates'
import type { AttendancePage, AttendanceSheet, AttendanceState } from '../grades/parse/attendance'
import type { CourseRef } from '../grades/types'
import { attendanceRisk, type AttendanceRisk } from './analyze'
import type { Sighting } from './lecturers'
import { INFO_ATTENDANCE, INFO_ATTENDANCE_COURSES } from './sources'
import type { CourseAttendance } from './types'

const statusText = (s: AttendanceState) => (typeof s === 'string' ? s : s.raw)
/** `Wednesday 07/10/2026` (any weekday name, any culture) to yyyy-mm-dd; the text itself when no date is found. */
export const sessionDate = (text: string) => fromDmy(/\d{1,2}\/\d{1,2}\/\d{4}/.exec(text)?.[0] ?? '') ?? text

export function courseAttendance(ref: CourseRef, sheet: AttendanceSheet): CourseAttendance {
  return {
    courseId: ref.id,
    termId: ref.termId,
    code: ref.code ?? sheet.header?.code ?? '',
    group: sheet.sessions.find((s) => s.group)?.group ?? '',
    rows: sheet.sessions.map((s) => ({ date: sessionDate(s.date), slot: s.slot, room: s.room, lecturer: s.lecturer || null, status: statusText(s.status) })),
    total: sheet.counts.total,
    absent: sheet.counts.absent,
    notYet: sheet.counts.notYet,
    exempt: sheet.counts.exempt,
  }
}

/** Lecturer sightings from attendance rows (R3.1), for the lecturer directory. */
export const sightingsFromAttendance = (list: CourseAttendance[]): Sighting[] =>
  list.flatMap((c) => c.rows.map((r) => ({ lecturer: r.lecturer, code: c.code, group: c.group, date: r.date })))

/** The term FAP selects on /Report/Attendance and its courses, from the cache; null before the first read. */
export async function currentAttendanceTerm(): Promise<{ termId: string | null; courses: CourseRef[]; fetchedAt: number } | null> {
  const p = await peek<AttendancePage>(INFO_ATTENDANCE_COURSES)
  if (!p) return null
  const termId = p.value.selectedTermId
  const courses = p.value.courses.filter((c) => !termId || !c.termId || c.termId === termId).map((c) => ({ ...c, termId: c.termId || termId || '' }))
  return { termId, courses, fetchedAt: p.fetchedAt }
}

export interface CourseRisk { ref: CourseRef; attendance: CourseAttendance; risk: AttendanceRisk; fetchedAt: number }

type Rules = (codes: string[]) => Promise<Record<string, { attendance: { minPercent: number } } | null>>
const defaultRules: Rules = async (codes) => {
  if (!codes.length) return {}
  const r = await dataClient().rules(codes).catch(() => null)
  return r?.ok ? r.value.subjects : {}
}

/**
 * Each current-term course whose attendance is cached, with its risk (R4.2, R4.3) against the syllabus
 * requirement (80 % when the rubric has none). Past terms never count, so Record reads raise no alert.
 */
/** The cached attendance of each current-term course, in FAP's course order; courses not read yet are left out. */
export async function currentAttendance(): Promise<{ ref: CourseRef; attendance: CourseAttendance; fetchedAt: number }[]> {
  const term = await currentAttendanceTerm()
  if (!term || !(await readStore(`cache:${INFO_ATTENDANCE}`))) return []
  const all = await Promise.all(term.courses.map(async (ref) => ({ ref, c: await peek<AttendanceSheet>(INFO_ATTENDANCE, { termId: ref.termId, courseId: ref.id }) })))
  return all.flatMap(({ ref, c }) => (c ? [{ ref, attendance: courseAttendance(ref, c.value), fetchedAt: c.fetchedAt }] : []))
}

export async function currentRisks(rules: Rules = defaultRules): Promise<CourseRisk[]> {
  const list = (await currentAttendance()).filter((x) => x.attendance.total > 0)
  const byCode = await rules([...new Set(list.map((x) => x.ref.code).filter((c): c is string => !!c))])
  return list.map((x) => ({ ...x, risk: attendanceRisk(x.attendance, x.ref.code ? byCode[x.ref.code] ?? null : null) }))
}
