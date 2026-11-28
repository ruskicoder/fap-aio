// "Refresh from FLM" on a subject's detail (platform R6.1, R6.2, R6.4, R6.5; info INF-4.2): asks for FLM
// access through the grant window the first time, reads the subject's syllabus through `flm.refresh`,
// shows the live-data badge with its read time and a way to remove the live copy, and the sign-in prompt
// with a link when FLM is signed out. The extension never signs in for the student.
import { useEffect, useRef, useState } from 'react'
import { call } from '../../../shared/call'
import type { ReplyError } from '../../../shared/messages'
import type { FlmRefreshResult, SubjectEntry } from '../../../shared/data/types'
import { dataClient } from '../../../content/data-client'
import { Tag, button } from '../../scheduler/views/common'

export const SIGN_IN_TEXT = 'Sign in to FLM to refresh syllabi'
const link = 'font-medium text-orange-700 underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'
const TONES = { info: 'bg-gray-50 text-gray-700', error: 'bg-red-50 text-red-800', warning: 'bg-amber-50 text-amber-900' } as const

type Note = { tone: keyof typeof TONES; text: string; signIn?: string }
type Busy = 'reading' | 'removing' | null

/** "29 Nov 2026, 14:05" in Vietnam time, like the other stamps in the panel. */
export const readTime = (ms: number) =>
  new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })

const REFUSED = 'FLM access was not granted, so nothing was read. Refresh from FLM asks again next time.'

export function failureText(e: ReplyError): string {
  switch (e.kind) {
    case 'permission': return REFUSED
    case 'flm-unreachable': return 'FLM could not be reached. Check your connection, then try again.'
    case 'flm-layout': return 'FLM answered with a page FAP-AIO cannot read; its layout may have changed. The syllabus shown stays.'
    case 'timeout': return 'FLM took too long to answer. Try again in a minute.'
    default: return 'The read from FLM stopped before it finished. The syllabus shown stays; try again.'
  }
}

export function outcomeNote(r: FlmRefreshResult): Note {
  switch (r.outcome) {
    case 'updated': return { tone: 'info', text: `Updated from FLM: syllabus ${r.syllabusId}${r.approvedDate ? `, approved ${r.approvedDate}` : ''}.` }
    case 'current': return { tone: 'info', text: `FLM's syllabus (${r.syllabusId}) is not newer than the one shown, so nothing changed.` }
    case 'not-found': return { tone: 'warning', text: `FLM has no syllabus for ${r.code}. The data shown stays.` }
    case 'signed-out': return { tone: 'warning', text: SIGN_IN_TEXT, signIn: r.signInUrl }
  }
}

export function FlmRefresh({ code, entry, onChanged }: { code: string; entry: SubjectEntry | null; onChanged: () => void }) {
  const [busy, setBusy] = useState<Busy>(null)
  const [note, setNote] = useState<Note | null>(null)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => { setNote(null) }, [code])

  const refresh = async () => {
    setBusy('reading')
    setNote({ tone: 'info', text: 'Reading FLM: the search page, then the syllabus a few seconds later.' })
    const perm = await call<{ granted: boolean }>({ type: 'perm.request', perm: 'flm', reason: `Refresh ${code} from FLM` })
    if (!live.current) return
    if (!perm.ok || !perm.value.granted) { setBusy(null); setNote({ tone: 'error', text: REFUSED }); return }
    const r = await call<FlmRefreshResult>({ type: 'flm.refresh', code })
    if (!live.current) return
    setBusy(null)
    if (!r.ok) { setNote({ tone: 'error', text: failureText(r.error) }); return }
    setNote(outcomeNote(r.value))
    if (r.value.outcome === 'updated') { dataClient().clear(); onChanged() }
  }

  const remove = async () => {
    setBusy('removing')
    const r = await call<{ removed: boolean }>({ type: 'flm.remove', code })
    if (!live.current) return
    setBusy(null)
    if (!r.ok) { setNote({ tone: 'error', text: 'The live copy could not be removed. Try again.' }); return }
    setNote({ tone: 'info', text: "Live copy removed. The syllabus from FAP-AIO's data applies again." })
    dataClient().clear()
    onChanged()
  }

  const fetchedAt = entry?.source === 'live' ? entry.fetchedAt : undefined
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} onClick={() => void refresh()} disabled={busy !== null} aria-busy={busy === 'reading'}>
          {busy === 'reading' ? 'Reading FLM' : 'Refresh from FLM'}
        </button>
        {entry?.source === 'live' && (
          <>
            <span className="text-xs text-gray-700"><Tag tint="green">Live from FLM</Tag>{fetchedAt !== undefined && <> read {readTime(fetchedAt)}</>}</span>
            <button type="button" className={button} onClick={() => void remove()} disabled={busy !== null}>Remove live copy</button>
          </>
        )}
      </div>
      <div aria-live="polite" className="mt-1.5">
        {note && (
          <p className={`rounded px-2 py-1 text-xs ${TONES[note.tone]}`}>
            {note.text}{note.signIn && <>{'. '}<a className={link} href={note.signIn} target="_blank" rel="noopener noreferrer">Open FLM to sign in</a></>}
          </p>
        )}
      </div>
    </div>
  )
}
