// Info parsers (info R5.4, R2.3 to R2.5, R7.1, R7.2, R7.6; design "Sources" and "Parsers"): the unread flag
// (JSON), the bell list from `data-notification-*` attributes, the curriculum table by column position, the
// news and document lists by column position and the news detail by its documented classes (INF-1.2).
import { z } from 'zod'
import { LayoutChangedError } from '../../content/fap/registry'
import { pad2 } from '../../shared/dates'
import type { CurriculumRow, Notice, Unread, Capstone, DocItem, NewsDetailPage, NewsItem } from './types'

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()
const CODE = /\b[A-Z][A-Za-z]{1,5}\d{3}[a-z]?\b/g

const unreadSchema = z.object({ hasUnread: z.boolean() }).passthrough()
export function parseUnread(value: unknown): Unread {
  const r = unreadSchema.safeParse(value)
  if (!r.success) throw new LayoutChangedError('/Notification/UnreadCount is not { hasUnread }')
  return { hasUnread: r.data.hasUnread }
}

/** Read state: the attribute when it says true or false, otherwise FAP's `unread-noti` class. */
function isRead(el: Element): boolean {
  const a = (el.getAttribute('data-notification-is-read') ?? '').toLowerCase()
  if (a === 'true') return true
  if (a === 'false') return false
  return !el.classList.contains('unread-noti')
}

export function parseBell(doc: Document): Notice[] {
  const items = [...doc.querySelectorAll('[data-notification-item]')]
  if (!items.length) {
    if (doc.querySelector('[data-notification-list], .jidox-notification-empty, .fap-empty-state')) return []
    throw new LayoutChangedError('no [data-notification-item] in the bell list')
  }
  return items.flatMap((el) => {
    const id = el.getAttribute('data-notification-id') ?? ''
    if (!id) return []
    return [{
      id,
      linkUrl: el.getAttribute('data-notification-link-url') ?? '',
      sourceCode: el.getAttribute('data-notification-source-code') ?? '',
      isRead: isRead(el),
      title: clean(el.querySelector('.jidox-notification-item__title, .noti-item-title')?.textContent),
      time: clean(el.querySelector('.jidox-notification-item__time')?.textContent),
    }]
  })
}

const codesIn = (s: string) => [...new Set(s.match(CODE) ?? [])]

export function parseCurriculum(doc: Document): CurriculumRow[] {
  const table = [...doc.querySelectorAll('.content-page table.fap-sheet')].find((t) => t.querySelectorAll('thead th').length >= 6)
  if (!table) {
    if (doc.querySelector('.content-page .fap-empty-state, .content-page .fap-empty-card')) return []
    throw new LayoutChangedError('no curriculum table.fap-sheet on /Curriculum')
  }
  return [...table.querySelectorAll('tbody tr')].flatMap((tr) => {
    const td = [...tr.querySelectorAll('td')]
    if (td.length < 6) return []
    const code = clean(td[1]!.textContent)
    if (!code) return []
    const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null)
    const link = tr.querySelector<HTMLAnchorElement>('a[href*="/Subject/Detail/"]')?.getAttribute('href') ?? null
    return [{
      no: num(clean(td[0]!.textContent)),
      code,
      name: clean(td[2]!.textContent),
      term: num(clean(td[3]!.textContent)),
      prerequisites: codesIn(clean(td[4]!.textContent)),
      replacements: codesIn(clean(td[5]!.textContent)).filter((c) => c !== code),
      credits: null,
      detailUrl: link,
    }]
  })
}

// ---- Capstone project (info R10.1, INF-7.1) -------------------------------------------------------------
// Found by structure, so the Vietnamese culture works: each field is a div.student-profile-field whose own
// icon says what it holds; the value is in .student-profile-field__value. Labels are never matched.
const CAPSTONE_ICONS = { 'ri-lightbulb-line': 'titleEn', 'ri-translate-2': 'titleVi', 'ri-edit-line': 'updatedOn' } as const

const fieldValue = (field: Element) => {
  const v = (field.querySelector('.student-profile-field__value')?.textContent ?? '').replace(/\s+/g, ' ').trim()
  return v === '' || v === '-' ? null : v
}
const iconOf = (field: Element) => {
  const i = [...field.children].find((c) => c.tagName === 'I') ?? field.querySelector('i')
  return i ? (Object.keys(CAPSTONE_ICONS) as (keyof typeof CAPSTONE_ICONS)[]).find((k) => i.classList.contains(k)) ?? null : null
}

/** dd/MM/yyyy to yyyy-MM-dd; anything else is kept as FAP shows it. */
const isoDay = (s: string | null) => { const m = s ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) : null; return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : s }

/** The capstone card's fields, or null when FAP shows no topic (no card, or "-" for both titles). */
export function parseCapstone(doc: Document): Capstone | null {
  const anchor = [...doc.querySelectorAll('div.student-profile-field')].find((f) => iconOf(f) === 'ri-lightbulb-line')
  if (!anchor) return null
  // The fields of the same card: the nearest container that holds the anchor's siblings.
  const scope = anchor.closest('.card') ?? anchor.closest('.student-profile-grid') ?? anchor.parentElement ?? doc.body
  const out: Capstone = { titleEn: null, titleVi: null, updatedOn: null }
  for (const f of scope.querySelectorAll('div.student-profile-field')) {
    const icon = iconOf(f)
    if (icon && out[CAPSTONE_ICONS[icon]] === null) out[CAPSTONE_ICONS[icon]] = fieldValue(f)
  }
  out.updatedOn = isoDay(out.updatedOn)
  return out.titleEn || out.titleVi ? out : null
}

// ---- News and documents (info R7.1, R7.2, R7.6; INF-1.2) -------------------------------------------------
// Lists by column position (docs/20-architecture/fap-v2/news.md, pages.md "Paged lists"): /News is No., Title,
// Type, Expires, Pinned, Created at, Details; /Document is No., Name, Type, File, Active, Audience, Created at,
// Details. Rows are found by their detail link, so a changed column count still yields ids and titles (raw
// fallback). The live layout check is owed at UAT (gate G-SELECTORS waived 2026-11-29, see the vet list).

export type Culture = 'en' | 'vi'
export const cultureOf = (doc: Document): Culture => ((doc.documentElement?.getAttribute('lang') ?? '').toLowerCase().startsWith('vi') ? 'vi' : 'en')

/**
 * FAP's list and detail dates: `M/d/yyyy h:mm AM` in en, `dd/MM/yyyy HH:mm` in vi. A first or second number
 * above 12 settles the order whatever the culture. Returns `yyyy-mm-ddTHH:mm`, `yyyy-mm-dd` without a time,
 * or null for text that holds no valid date.
 */
export function fapDateTime(text: string, culture: Culture): string | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([AaPp][Mm])\b)?)?/.exec(text)
  if (!m) return null
  const a = Number(m[1])
  const b = Number(m[2])
  const dayFirst = a > 12 ? true : b > 12 ? false : culture === 'vi'
  const [d, mo] = dayFirst ? [a, b] : [b, a]
  const y = Number(m[3])
  const t = new Date(Date.UTC(y, mo - 1, d))
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null
  const day = `${y}-${pad2(mo)}-${pad2(d)}`
  if (m[4] === undefined) return day
  let h = Number(m[4])
  const min = Number(m[5])
  const ampm = m[6]?.toUpperCase()
  if (ampm === 'PM' && h < 12) h += 12
  if (ampm === 'AM' && h === 12) h = 0
  return h > 23 || min > 59 ? day : `${day}T${pad2(h)}:${pad2(min)}`
}

/** The guid of a `/News/Detail/{guid}` or `/Document/Detail/{guid}` link. */
export const detailId = (href: string) => /\/(?:News|Document)\/Detail\/([^/?#\s]+)/i.exec(href)?.[1] ?? null
const blank = (s: string) => (s === '' || s === '-' || s === '\u2014' ? '' : s)
const isEmptyList = (doc: Document) => !!doc.querySelector('.fap-empty-state, .fap-empty-card, table.fap-sheet')

function rowsWith(doc: Document, link: string): Element[] {
  return [...new Set([...doc.querySelectorAll(`tr ${link}`)].map((a) => a.closest('tr')!).filter((tr) => tr.closest('tbody, table')))]
}
/** The last cell whose text holds a date: the raw fallback when the columns moved. */
const lastDateCell = (td: Element[]) => [...td].reverse().map((c) => clean(c.textContent)).find((t) => /\d{1,2}\/\d{1,2}\/\d{4}/.test(t)) ?? ''

export function parseNewsList(doc: Document): NewsItem[] {
  const culture = cultureOf(doc)
  const rows = rowsWith(doc, 'a[href*="/News/Detail/"]')
  if (!rows.length) {
    if (isEmptyList(doc)) return []
    throw new LayoutChangedError('no /News/Detail links in the /News list')
  }
  const seen = new Set<string>()
  return rows.flatMap((tr) => {
    const a = tr.querySelector<HTMLAnchorElement>('a[href*="/News/Detail/"]')!
    const href = a.getAttribute('href') ?? ''
    const id = detailId(href)
    if (!id || seen.has(id)) return []
    seen.add(id)
    const td = [...tr.querySelectorAll('td')]
    const byPosition = td.length >= 7
    const titleCell = byPosition ? td[1]! : a
    const createdText = byPosition ? clean(td[5]!.textContent) : lastDateCell(td)
    const expires = byPosition ? blank(clean(td[3]!.textContent)) : ''
    const pinCell = byPosition ? td[4]! : null
    return [{
      id,
      title: clean(titleCell.textContent) || clean(a.textContent),
      type: byPosition ? blank(clean(td[2]!.textContent)) : '',
      createdAt: fapDateTime(createdText, culture) ?? '',
      createdText,
      expiresAt: expires ? fapDateTime(expires, culture)?.slice(0, 10) ?? null : null,
      // Pinned is unobserved in the capture (1 of 600 items); any mark in the cell counts.
      pinned: !!pinCell && (clean(pinCell.textContent) !== '' || !!pinCell.querySelector('i, svg, .badge, img')),
      url: `/News/Detail/${id}`,
    }]
  })
}

export function parseDocuments(doc: Document): DocItem[] {
  const culture = cultureOf(doc)
  const rows = rowsWith(doc, 'a[href*="/Document/Detail/"]')
  if (!rows.length) {
    if (isEmptyList(doc)) return []
    throw new LayoutChangedError('no /Document/Detail links in the /Document list')
  }
  const seen = new Set<string>()
  return rows.flatMap((tr) => {
    const href = tr.querySelector('a[href*="/Document/Detail/"]')!.getAttribute('href') ?? ''
    const id = detailId(href)
    if (!id || seen.has(id)) return []
    seen.add(id)
    const td = [...tr.querySelectorAll('td')]
    const byPosition = td.length >= 8
    const createdText = byPosition ? clean(td[6]!.textContent) : lastDateCell(td)
    const file = byPosition ? td[3]!.querySelector('a[href]')?.getAttribute('href') ?? null : null
    const name = byPosition ? clean(td[1]!.textContent) : td.map((c) => clean(c.textContent)).find((t) => t && !/^\d+$/.test(t)) ?? ''
    return [{
      id,
      name,
      type: byPosition ? blank(clean(td[2]!.textContent)) : '',
      createdAt: fapDateTime(createdText, culture) ?? '',
      createdText,
      url: `/Document/Detail/${id}`,
      fileUrl: file && /^https:\/\//i.test(file) ? file : null,
      audience: byPosition ? blank(clean(td[5]!.textContent)) : '',
    }]
  })
}

/** `Label: value` meta items keep the value; items without a label keep their text. */
const metaValue = (el: Element) => { const t = clean(el.textContent); const i = t.indexOf(': '); return i >= 0 ? t.slice(i + 2).trim() : t }

/**
 * A news detail page (news.md "Detail page"): meta items told apart by their icons (campus
 * `ri-building-2-line`, expiry `--expiry` or `ri-time-line`), the body `.fap-news-content`, outside links
 * (Cloudflare e-mail links dropped) and attachments `.fap-news-attachment [data-file-ref]`.
 */
export function parseNewsDetail(doc: Document): NewsDetailPage {
  const bodyEl = doc.querySelector('.fap-news-content')
  if (!bodyEl && !doc.querySelector('.fap-news-detail-title')) throw new LayoutChangedError('no .fap-news-content and no .fap-news-detail-title on /News/Detail')
  const culture = cultureOf(doc)
  const meta = [...doc.querySelectorAll('.fap-news-detail-meta__item')]
  const byIcon = (cls: string) => meta.find((m) => m.querySelector(`i.${cls}`))
  const campusEl = byIcon('ri-building-2-line')
  const expiryEl = meta.find((m) => m.classList.contains('fap-news-detail-meta__item--expiry')) ?? byIcon('ri-time-line')
  const links = [...new Set([...(bodyEl?.querySelectorAll('a[href]') ?? [])].map((a) => a.getAttribute('href') ?? '').filter((h) => /^https?:\/\//i.test(h)))].slice(0, 20)
  const attachments = [...doc.querySelectorAll('.fap-news-attachment')].flatMap((el) => {
    const fileRef = (el.matches('[data-file-ref]') ? el : el.querySelector('[data-file-ref]'))?.getAttribute('data-file-ref') ?? ''
    return fileRef ? [{ name: clean(el.textContent) || fileRef, fileRef }] : []
  })
  return {
    campus: campusEl ? metaValue(campusEl) || null : null,
    expires: expiryEl ? fapDateTime(metaValue(expiryEl), culture)?.slice(0, 10) ?? null : null,
    links,
    attachments,
    body: clean(bodyEl?.textContent).slice(0, 8000),
  }
}
