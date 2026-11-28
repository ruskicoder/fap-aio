// Info, Lecturers (info R3.1 to R3.7): each lecturer of the student's synced classes and current attendance,
// with the shortcode, the derived addresses (fe.edu.vn preferred) with copy and mail-to, the subjects and
// groups, the last session, how the addresses are made, and a local display name and note.
import { useCallback, useEffect, useState } from 'react'
import { subscribe } from '../../../shared/storage/catalog'
import { todayVn } from '../../../shared/dates'
import { ago } from '../../../content/panel/StatusStrip'
import { errorText } from '../../../content/panel/errors'
import { registerRefresh } from '../../../content/panel/keys'
import { Empty, Message, Tag, button, dayLabel, primary } from '../../scheduler/views/common'
import { engine } from '../../scheduler/sync'
import { loadAttendance, attendanceState } from '../../grades/attendance'
import { loadDirectory, type Directory } from '../directory'
import { setLecturerNote, type Lecturer } from '../lecturers'

const input = 'h-control w-full rounded border border-gray-300 bg-white px-2 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'
const link = 'break-all font-medium text-orange-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'
const small = 'inline-flex h-6 min-w-[var(--aio-hit,24px)] items-center rounded border border-gray-300 px-2 text-xs hover:bg-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'

function NoteForm({ l, done }: { l: Lecturer; done: (saved: boolean) => void }) {
  const [name, setName] = useState(l.name ?? '')
  const [note, setNote] = useState(l.note ?? '')
  return (
    <form className="mt-2 flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); void setLecturerNote(l.key, { displayName: name, note }).then(() => done(true)) }}>
      <label className="text-xs font-medium text-gray-700">Display name
        <input className={`${input} mt-0.5`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="text-xs font-medium text-gray-700">Note
        <textarea className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="text-[11px] text-gray-500">Kept in this browser only. Clear both fields to remove them.</p>
      <div className="flex gap-2">
        <button type="submit" className={primary}>Save</button>
        <button type="button" className={button} onClick={() => done(false)}>Cancel</button>
      </div>
    </form>
  )
}

function LecturerCard({ l, today, copy }: { l: Lecturer; today: string; copy: (addr: string) => void }) {
  const [editing, setEditing] = useState(false)
  return (
    <li className="mx-3 my-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-2" data-lecturer={l.key}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 break-words text-[13px] font-medium leading-snug">
          {l.name ? <>{l.name} <span className="font-normal text-gray-600">({l.display})</span></> : l.display}
        </p>
        {!editing && <button type="button" className={small} aria-label={`Edit name and note for ${l.display}`} onClick={() => setEditing(true)}>{l.name || l.note ? 'Edit note' : 'Add note'}</button>}
      </div>
      <p className="mt-0.5 flex flex-wrap gap-x-3 break-words text-xs leading-relaxed text-gray-600">
        <span><b className="font-medium text-gray-900">Teaches you:</b> {l.subjects.map((s) => (s.group ? `${s.code} (${s.group})` : s.code)).join(', ')}</span>
        <span><b className="font-medium text-gray-900">{l.lastSeen > today ? 'Classes until' : 'Last session'}:</b> {/^\d{4}-\d{2}-\d{2}$/.test(l.lastSeen) ? dayLabel(l.lastSeen) : l.lastSeen}</span>
      </p>
      {l.emails.length ? (
        <ul className="mt-1 flex flex-col gap-1" aria-label={`Addresses of ${l.display}`}>
          {l.emails.map((addr, i) => (
            <li key={addr} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <a className={link} href={`mailto:${addr}`}>{addr}</a>
              {i === 0 && <Tag tint="green">Preferred</Tag>}
              <button type="button" className={small} aria-label={`Copy ${addr}`} onClick={() => copy(addr)}>Copy</button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-xs text-gray-600">This is not a FAP login, so no address is derived.</p>}
      {l.note && !editing && <p className="mt-1 whitespace-pre-wrap break-words rounded bg-gray-50 px-2 py-1 text-xs text-gray-800">{l.note}</p>}
      {editing && <NoteForm l={l} done={() => setEditing(false)} />}
    </li>
  )
}

export function LecturersView() {
  const [dir, setDir] = useState<Directory | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const reload = useCallback(() => void loadDirectory().then(setDir, (e: unknown) => setError(String(e))), [])
  useEffect(() => {
    reload()
    const offs = ['timetable', 'info.user', 'cache:grades.attendance', 'cache:grades.attendanceTerm'].map((k) => subscribe(k as 'timetable', reload))
    return () => offs.forEach((off) => off())
  }, [reload])
  // Refresh: this week's classes, then the current term's attendance not read in the last 30 minutes.
  const refresh = useCallback(async () => {
    setBusy(true)
    setError(null)
    const w = await engine.syncWeek(todayVn())
    if (!w.ok) setError(errorText(w.error))
    else {
      await loadAttendance()
      setError(attendanceState().error)
    }
    setBusy(false)
    reload()
  }, [reload])
  useEffect(() => registerRefresh('info/lecturers', () => void refresh()), [refresh])
  const copy = (addr: string) => {
    void navigator.clipboard.writeText(addr).then(() => setStatus(`Copied ${addr}`), () => setStatus(`Copy did not work. Select the address to copy it: ${addr}`))
  }
  const today = todayVn()
  const list = dir?.lecturers ?? []
  return (
    <div className="pb-3">
      <div className="flex items-center gap-2 px-3 pb-1 pt-2.5">
        <p className="min-w-0 flex-1 text-xs text-gray-600">{list.length} {list.length === 1 ? 'lecturer' : 'lecturers'}{dir?.syncedAt ? ` · read ${ago(dir.syncedAt)}` : ''}</p>
        <button type="button" className={button} disabled={busy} aria-busy={busy} onClick={() => void refresh()}>{busy ? 'Reading' : 'Refresh'}</button>
      </div>
      {error && <div className="px-3"><Message tone="error">{error}</Message></div>}
      <details className="mx-3 mt-1 rounded border border-gray-200 px-2.5 py-1.5 text-xs text-gray-700">
        <summary className="cursor-pointer font-medium text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500">How these addresses are made</summary>
        <p className="mt-1">A lecturer's FAP login is the first name plus the initials of the last and middle names, plus a number when the same login exists already (AnhND3 is Nguyen Duc Anh, the third one).</p>
        <p className="mt-1">The addresses are derived from that login, not looked up: login@fe.edu.vn (preferred) and login@fpt.edu.vn. Check the address before you send anything important.</p>
      </details>
      <p role="status" aria-live="polite" className="px-3 pt-1 text-xs text-gray-700">{status}</p>
      {dir && !list.length && (
        <Empty title="No lecturers yet">
          <p className="text-xs text-gray-600">Lecturers come from your synced classes and this term's attendance.</p>
          <button type="button" className={button} disabled={busy} onClick={() => void refresh()}>Sync this week</button>
        </Empty>
      )}
      <ul aria-label="Lecturers" className="m-0 list-none p-0">
        {list.map((l) => <LecturerCard key={l.key} l={l} today={today} copy={copy} />)}
      </ul>
    </div>
  )
}
