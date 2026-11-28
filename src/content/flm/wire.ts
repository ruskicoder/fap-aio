// The FAP tab parses FLM pages for the service worker, which has no DOM parser (platform R6.3): the search
// page for the syllabus id (`flm.parseSearch`), then the detail page (`flm.parse`).
import { onMessage } from '../../shared/call'
import { parseFlmDetail, parseFlmSearch } from './parse'

let wired = false
export function wireFlmParse(): void {
  if (wired) return
  wired = true
  onMessage('flm.parseSearch', (m) => parseFlmSearch(m.html, m.code))
  onMessage('flm.parse', (m) => parseFlmDetail(m.html, m.code, m.sylId))
}
