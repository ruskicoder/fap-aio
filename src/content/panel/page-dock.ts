// Panel side of the page narrowing (panel-ux R1.5; PNL-4.2): the panel asks the appearance pipeline's dock
// layer (src/features/appearance/layout/dock.ts, run by the document_start entry) for a width and gets the
// answer back while the request is dispatched. No answer, or missing Jidox targets, means the page is not
// narrowed and the panel covers it, which the panel then says (overlay fallback).
import { DOCK_EVENT, DOCK_STATE_EVENT, readDockState, type DockState } from '../../features/appearance/layout/dock'

export { DOCK_CLASS } from '../../features/appearance/layout/dock'
export type { DockState }

/** Asks for the page to narrow by `width` px (null: full width again); returns the answer, or null when nobody answered. */
export function setPageDock(width: number | null, doc: Document = document): DockState | null {
  let answer: DockState | null = null
  const onState = (e: Event) => { answer = readDockState(e) }
  doc.addEventListener(DOCK_STATE_EVENT, onState)
  try {
    doc.dispatchEvent(new CustomEvent(DOCK_EVENT, { detail: width }))
  } finally {
    doc.removeEventListener(DOCK_STATE_EVENT, onState)
  }
  return answer
}
