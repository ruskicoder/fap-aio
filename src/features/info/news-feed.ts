// The classified news list (info R7.3 to R7.9; INF-1.2): the first /News page from the cache, classified by
// data/news/news-rules.json (the INF-2.2 classifier) with the student's context and the detail pages already
// read, reposts merged, and the panel's read marks. Shared by the alerts, the background refresh (P1 detail
// reads) and the News view. It reads cached pages only.
import { peek } from '../../content/fap/registry'
import { read, update } from '../../shared/storage/catalog'
import { dataClient } from '../../content/data-client'
import type { NewsRulesFile } from '../../shared/data/schemas'
import { GRADES_TERM_COURSES, GRADES_TRANSCRIPT } from '../grades/sources'
import type { TermCourses, Transcript } from '../grades/types'
import { bodyDeadline, classifyNews, dedupeNews, isThesisCode, type NewsClass, type NewsContext } from './news'
import { readInfoUser } from './lecturers'
import { INFO_NEWS, INFO_NEWS_DETAIL } from './sources'
import type { NewsDetailPage, NewsItem } from './types'

/** News items the student opened from the panel, by id, with the time (catalog retention: 30 days). */
export interface InfoState { newsSeen: Record<string, number> }

declare module '../../shared/storage/catalog' {
  interface StoreMap { 'info.state': InfoState }
}

/**
 * The personalization context (R7.5): subjects of the current term and every transcript subject not passed,
 * a Coursera subject among the current courses, thesis or capstone enrolment, and the watch keywords. Cohort
 * and campus stay unknown: FAP shows them on no page FAP-AIO reads, and the list is scoped to the campus.
 */
export async function newsContext(): Promise<NewsContext> {
  const [t, tc, user] = await Promise.all([peek<Transcript>(GRADES_TRANSCRIPT), peek<TermCourses>(GRADES_TERM_COURSES), readInfoUser()])
  const current = (tc?.value.courses ?? []).map((c) => c.code).filter((c): c is string => !!c)
  const rows = t?.value.rows ?? []
  const open = rows.filter((r) => r.status !== 'passed' && r.status !== 'exempt').map((r) => r.code)
  const r = current.length ? await dataClient().rules(current).catch(() => null) : null
  return {
    subjects: [...new Set([...current, ...open])],
    courseraInProgress: !!r?.ok && current.some((c) => r.value.subjects[c]?.coursera.required === true),
    thesis: [...current, ...rows.filter((x) => x.status === 'in-progress').map((x) => x.code)].some(isThesisCode),
    cohort: null,
    campus: null,
    watch: user.watchKeywords,
  }
}

export interface ClassifiedNews {
  item: NewsItem
  cls: NewsClass
  detail: NewsDetailPage | null
  /** Opened from the panel (R7.3). */
  seen: boolean
}

export interface NewsFeed { list: ClassifiedNews[]; fetchedAt: number | null; error: string | null }

export async function readSeen(): Promise<Record<string, number>> {
  return (await read('info.state'))?.newsSeen ?? {}
}

/** Marks a news item read once the student opens it from the panel (R7.3). */
export function markNewsSeen(id: string, now = Date.now()): Promise<InfoState> {
  return update('info.state', (old) => ({ ...old, newsSeen: { ...(old?.newsSeen ?? {}), [id]: now } }))
}

/**
 * The first news page, classified, hidden (staff-only) items dropped, reposts merged (R7.8), newest first.
 * Without a cached list the feed is empty; without the rules file it says so.
 */
export async function newsFeed(opts: { rules?: NewsRulesFile; ctx?: NewsContext } = {}): Promise<NewsFeed> {
  const page = await peek<NewsItem[]>(INFO_NEWS)
  if (!page) return { list: [], fetchedAt: null, error: null }
  let rules = opts.rules
  if (!rules) {
    const r = await dataClient().newsRules().catch(() => null)
    if (!r?.ok) return { list: [], fetchedAt: page.fetchedAt, error: 'The news rules could not be loaded, so news cannot be sorted by importance.' }
    rules = r.value
  }
  const ctx = opts.ctx ?? (await newsContext())
  const seen = await readSeen()
  const entries = await Promise.all(page.value.map(async (item) => {
    const detail = (await peek<NewsDetailPage>(INFO_NEWS_DETAIL, { id: item.id }))?.value ?? null
    const cls = classifyNews(item.title, rules!, ctx, detail && { campus: detail.campus, expires: detail.expires, deadline: bodyDeadline(detail.body, rules!), body: detail.body })
    return { item, cls, detail, seen: item.id in seen, title: item.title, createdAt: item.createdAt, reposted: false }
  }))
  const merged = dedupeNews(entries.filter((e) => !e.cls.hidden))
  const list = merged.map(({ item, cls, detail, seen: s, reposted }) => ({ item, cls: { ...cls, reposted: !!reposted }, detail, seen: s }))
  return { list, fetchedAt: page.fetchedAt, error: null }
}

/** P1 items whose detail page is not read yet, newest first: the background reads at most 3 per cycle (R7.6). */
export const detailsWanted = (list: ClassifiedNews[]) => list.filter((n) => n.cls.priority === 'P1' && !n.detail).map((n) => n.item.id)
