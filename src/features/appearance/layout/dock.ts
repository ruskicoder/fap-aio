// The dock layer of the style pipeline (panel-ux R1.5, design "Docked mode"; PNL-4.2): while the panel is
// docked, FAP's page narrows by the panel's width. The panel (main content script) asks for a width with a
// DOM event; this document_start part checks the Jidox targets, answers at once whether the page narrows,
// and writes the width into the `dock` layer on the next animation frame, so a resize drag costs one
// stylesheet update per frame. The layer is layout and stays on under FAP default (D-6).
//
// Targets (docs/20-architecture/fap-v2/pages.md, Jidox template): `body` takes a right margin; the fixed top
// bar `.navbar-custom` and the footer `.footer` move their right edge in. The top bar and the content
// wrapper `.content-page` must exist: without them FAP's layout changed, the page is not narrowed, and the
// panel covers the page with a notice (overlay fallback). Live check owed at UAT (gate G-SELECTORS).
import type { StylePipeline } from '../pipeline'

export const DOCK_CLASS = 'fap-aio-docked'
/** Panel to page: `detail` is the width in px, or null to stop narrowing. */
export const DOCK_EVENT = 'fap-aio:dock'
/** Page to panel: `detail` is a JSON `DockState`, sent synchronously while the request is dispatched. */
export const DOCK_STATE_EVENT = 'fap-aio:dock-state'

/** Elements the narrowing needs; when one is missing the panel covers the page instead. */
export const DOCK_REQUIRED = ['.navbar-custom', '.content-page'] as const
/** Fixed bars moved in from the right edge when present. */
export const DOCK_FIXED = ['.navbar-custom', '.footer'] as const

export interface DockState {
  /** The width asked for, or null when the panel is not docked. */
  width: number | null
  /** True while the page is narrowed by `width`. */
  narrowed: boolean
  /** Required selectors not found on this page (FAP layout changed). */
  missing: string[]
}

const MAX_W = 4000

/** The `dock` layer for a width; the width lives in the sheet, so FAP's own `style` attributes stay untouched. */
export function dockCss(width: number): string {
  const d = `html.${DOCK_CLASS}`
  return [
    `${d}{--fap-aio-dock-w:${Math.round(width)}px}`,
    `${d} body{margin-right:var(--fap-aio-dock-w)!important}`,
    `${DOCK_FIXED.map((s) => `${d} ${s}`).join(',')}{right:var(--fap-aio-dock-w)!important}`,
  ].join('\n')
}

export const missingTargets = (doc: Document): string[] => DOCK_REQUIRED.filter((s) => !doc.querySelector(s))

/** A width from the event, or null; anything else (a page script's event, a bad value) counts as null. */
function widthOf(e: Event): number | null {
  const w = (e as CustomEvent<unknown>).detail
  return typeof w === 'number' && Number.isFinite(w) && w > 0 && w <= MAX_W ? w : null
}

export interface Dock {
  state(): DockState
  stop(): void
}

export function startDock(pipeline: StylePipeline, doc: Document = document, win: Window = window): Dock {
  let state: DockState = { width: null, narrowed: false, missing: [] }
  let frame: number | null = null
  const raf = (cb: () => void): number => (win.requestAnimationFrame ? win.requestAnimationFrame(cb) : win.setTimeout(cb, 16))
  const cancel = (id: number) => (win.cancelAnimationFrame ? win.cancelAnimationFrame(id) : win.clearTimeout(id))

  const render = () => {
    frame = null
    const root = doc.documentElement
    if (state.narrowed && state.width !== null) {
      pipeline.set('dock', dockCss(state.width))
      root.classList.add(DOCK_CLASS)
    } else {
      root.classList.remove(DOCK_CLASS)
      pipeline.set('dock', null)
    }
    pipeline.apply()
  }

  const onRequest = (e: Event) => {
    const width = widthOf(e)
    const missing = width === null ? [] : missingTargets(doc)
    state = { width, narrowed: width !== null && missing.length === 0, missing }
    // The answer goes out now, so the panel shows the notice in the same render; the CSS follows on a frame.
    doc.dispatchEvent(new CustomEvent(DOCK_STATE_EVENT, { detail: JSON.stringify(state) }))
    if (frame === null) frame = raf(render)
  }
  doc.addEventListener(DOCK_EVENT, onRequest)
  return {
    state: () => state,
    stop() {
      doc.removeEventListener(DOCK_EVENT, onRequest)
      if (frame !== null) cancel(frame)
      state = { width: null, narrowed: false, missing: [] }
      render()
    },
  }
}

/** Reads a state event; anything invalid reads as null. */
export function readDockState(e: Event): DockState | null {
  const raw = (e as CustomEvent<unknown>).detail
  if (typeof raw !== 'string') return null
  try {
    const s = JSON.parse(raw) as Partial<DockState>
    if (typeof s.narrowed !== 'boolean' || !Array.isArray(s.missing)) return null
    return { width: typeof s.width === 'number' ? s.width : null, narrowed: s.narrowed, missing: s.missing.filter((m): m is string => typeof m === 'string') }
  } catch {
    return null
  }
}
