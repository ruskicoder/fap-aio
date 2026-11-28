// The lecturer directory as the Lecturers view shows it (info R3.1 to R3.3, R3.7): synced timetable sessions
// and the current term's cached attendance rows, with the student's local names and notes. No FAP request.
import { read } from '../../shared/storage/catalog'
import { buildDirectory, readInfoUser, sightingsFromSessions, withNotes, type Lecturer } from './lecturers'
import { currentAttendance, sightingsFromAttendance } from './attendance'

export interface Directory { lecturers: Lecturer[]; syncedAt: number | null }

export async function loadDirectory(): Promise<Directory> {
  const [tt, att, user] = await Promise.all([read('timetable'), currentAttendance(), readInfoUser()])
  const sightings = [...sightingsFromSessions(tt?.sessions ?? []), ...sightingsFromAttendance(att.map((a) => a.attendance))]
  const stamps = [tt?.lastSync ?? null, ...att.map((a) => a.fetchedAt)].filter((x): x is number => typeof x === 'number')
  return { lecturers: withNotes(buildDirectory(sightings), user.lecturerNotes), syncedAt: stamps.length ? Math.max(...stamps) : null }
}
