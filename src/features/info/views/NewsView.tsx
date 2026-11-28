// Info, News (info R7.1 to R7.3, R7.10): FAP news and documents. News is classified by the rules file with
// the student's context, reposts merged and staff-only items hidden; filters by family group and priority;
// each item shows its deadline with days left; unread items are marked until opened from here. Selecting an
// item opens its FAP detail page in a new tab.
import { useEffect, useMemo, useRef, useState } from 'react'
import { subscribe } from '../../../shared/storage/catalog'
import { todayVn } from '../../../shared/dates'
import { panelRouter } from '../../../content/panel/host'
import { registerRefresh } from '../../../content/panel/keys'
import { SourceBar, useSource } from '../../../content/panel/use-source'
import type { Route } from '../../../shared/panel-state'
import { Empty, Message, SubTabs, Tag, button, dayLabel, select, type Tint } from '../../scheduler/views/common'
import { INFO_DOCUMENTS, INFO_NEWS } from '../sources'
import { markNewsSeen, newsFeed, type ClassifiedNews, type NewsFeed } from '../news-feed'
import { NEWS_GROUPS, NEWS_GROUP_LABELS, groupsOf, type NewsGroup } from '../news-groups'
import type { Priority } from '../news'
import type { DocItem, NewsItem } from '../types'

export const PRIORITY_TEXT: Record<Priority, string> = { P1: 'Important', P2: 'Useful', P3: 'Opportunity', P4: 'Low' }
const PRIORITY_TINT: Record<Priority, Tint> = { P1: 'red', P2: 'amber', P3: 'blue', P4: 'gray' }
const titleLink = 'text-gray-900 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'
const link = 'font-medium text-orange-700 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500'

const isoDay = (s: string) => (/^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null)
/** `Mon 5 Oct` from an ISO date or time; FAP's own text when the date could not be read. */
const when = (iso: string, raw: string) => { const d = isoDay(iso); return d ? dayLabel(d) : raw || 'unknown date' }
/** "today", "tomorrow", "in 5 days", "passed". */
export function daysLeftText(iso: string, today: string): string {
  const n = Math.round((Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000)
  return n < 0 ? 'passed' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`
}

function routeId(r: Route | undefined): string | null {
  return r && 'tab' in r && r.tab === 'info' && 'params' in r ? r.params?.id ?? null : null
}
/** The news id a deep link names (an alert or a Today item), following later links. */
function useRouteId(): string | null {
  const [id, setId] = useState(() => routeId(panelRouter?.current()))
  useEffect(() => panelRouter?.subscribe((r) => setId(routeId(r))), [])
  return id
}

function NewsCard({ n, today, focused }: { n: ClassifiedNews; today: string; focused: boolean }) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => { if (focused) ref.current?.scrollIntoView?.({ block: 'nearest' }) }, [focused])
  const { item, cls } = n
  const deadline = cls.deadline
  const near = deadline !== null && daysLeftText(deadline, today) !== 'passed' && Date.parse(`${deadline}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`) <= 3 * 86_400_000
  return (
    <li ref={ref} data-news={item.id} className={`mx-3 my-1.5 rounded-lg border bg-white px-2.5 py-2 ${focused ? 'border-orange-500 ring-1 ring-orange-500' : 'border-gray-200'}`}>
      <p className={`break-words text-[13px] leading-snug ${n.seen ? 'font-medium' : 'font-semibold'}`}>
        {!n.seen && <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 rounded-full bg-orange-600 align-[1px]" />}
        <a className={titleLink} href={item.url} target="_blank" rel="noopener noreferrer" onClick={() => void markNewsSeen(item.id)}>
          {item.title}{!n.seen && <span className="sr-only"> (unread)</span>}
        </a>
        <Tag tint={PRIORITY_TINT[cls.priority]}>{PRIORITY_TEXT[cls.priority]}</Tag>
        {item.pinned && <Tag tint="violet">Pinned</Tag>}
        {cls.reposted && <Tag tint="gray">Reposted</Tag>}
      </p>
      <p className="mt-0.5 flex flex-wrap gap-x-3 break-words text-xs leading-relaxed text-gray-600">
        <span><b className="font-medium text-gray-900">Posted:</b> {when(item.createdAt, item.createdText)}</span>
        {deadline && <span className={near ? 'text-red-800' : ''}><b className="font-medium text-gray-900">Deadline:</b> {dayLabel(deadline)}, {daysLeftText(deadline, today)}</span>}
        {(cls.expires ?? item.expiresAt) && <span><b className="font-medium text-gray-900">Expires:</b> {dayLabel((cls.expires ?? item.expiresAt)!)}</span>}
        <span><b className="font-medium text-gray-900">Group:</b> {groupsOf(cls.families).map((g) => NEWS_GROUP_LABELS[g]).join(', ')}</span>
        {item.type && <span><b className="font-medium text-gray-900">Type:</b> {item.type}</span>}
        {cls.personal.some((p) => p.startsWith('subject:')) && <span><b className="font-medium text-gray-900">Your subjects:</b> {cls.personal.filter((p) => p.startsWith('subject:')).map((p) => p.slice(8)).join(', ')}</span>}
      </p>
    </li>
  )
}

function DocCard({ d }: { d: DocItem }) {
  return (
    <li className="mx-3 my-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-2" data-document={d.id}>
      <p className="break-words text-[13px] font-medium leading-snug">
        <a className={titleLink} href={d.url} target="_blank" rel="noopener noreferrer">{d.name || 'Untitled document'}</a>
        {d.type && <Tag tint="gray">{d.type}</Tag>}
      </p>
      <p className="mt-0.5 flex flex-wrap gap-x-3 break-words text-xs leading-relaxed text-gray-600">
        <span><b className="font-medium text-gray-900">Added:</b> {when(d.createdAt, d.createdText)}</span>
        {d.audience && <span><b className="font-medium text-gray-900">For:</b> {d.audience}</span>}
        {d.fileUrl && <a className={link} href={d.fileUrl} target="_blank" rel="noopener noreferrer">Open file</a>}
      </p>
    </li>
  )
}

function useFeed(version: unknown): NewsFeed | null {
  const [feed, setFeed] = useState<NewsFeed | null>(null)
  const [bump, setBump] = useState(0)
  useEffect(() => {
    const offs = (['cache:info.newsDetail', 'info.state', 'info.user', 'cache:grades.transcript'] as const).map((k) => subscribe(k, () => setBump((b) => b + 1)))
    return () => offs.forEach((off) => off())
  }, [])
  useEffect(() => {
    let live = true
    void newsFeed().then((f) => { if (live) setFeed(f) }, (e: unknown) => { if (live) setFeed({ list: [], fetchedAt: null, error: String(e) }) })
    return () => { live = false }
  }, [version, bump])
  return feed
}

function NewsPane({ focusId }: { focusId: string | null }) {
  const src = useSource<NewsItem[]>(INFO_NEWS)
  const feed = useFeed(src.fetchedAt)
  const [group, setGroup] = useState<NewsGroup | 'all'>('all')
  const [prio, setPrio] = useState<Priority | 'all'>('all')
  useEffect(() => { if (focusId) { setGroup('all'); setPrio('all') } }, [focusId])
  useEffect(() => registerRefresh('info/news', () => void src.refresh()), [src.refresh])
  const today = todayVn()
  const list = feed?.list ?? []
  const shown = useMemo(() => list.filter((n) => (group === 'all' || groupsOf(n.cls.families).includes(group)) && (prio === 'all' || n.cls.priority === prio)), [list, group, prio])
  const unread = list.filter((n) => !n.seen).length
  return (
    <>
      <SourceBar state={src} text={`${list.length} items, ${unread} unread`} />
      {src.error && <div className="px-3"><Message tone="error">{src.error}</Message></div>}
      {feed?.error && <div className="px-3 pt-1"><Message tone="error">{feed.error}</Message></div>}
      {list.length > 0 && <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5">
        <label className="inline-flex items-center gap-1.5 text-xs text-gray-700">Group
          <select className={select} value={group} onChange={(e) => setGroup(e.target.value as NewsGroup | 'all')}>
            <option value="all">All groups</option>
            {NEWS_GROUPS.map((g) => <option key={g} value={g}>{NEWS_GROUP_LABELS[g]}</option>)}
          </select>
        </label>
        <label className="inline-flex items-center gap-1.5 text-xs text-gray-700">Priority
          <select className={select} value={prio} onChange={(e) => setPrio(e.target.value as Priority | 'all')}>
            <option value="all">All</option>
            {(['P1', 'P2', 'P3', 'P4'] as const).map((p) => <option key={p} value={p}>{PRIORITY_TEXT[p]}</option>)}
          </select>
        </label>
      </div>}
      {!list.length && !src.loading && (
        <Empty title="No news read yet">
          <p className="text-xs text-gray-600">FAP-AIO reads the first page of FAP news and sorts it by importance.</p>
          <button type="button" className={button} onClick={() => void src.refresh()}>Read news from FAP</button>
        </Empty>
      )}
      {list.length > 0 && !shown.length && (
        <Empty title="No news matches these filters">
          <button type="button" className={button} onClick={() => { setGroup('all'); setPrio('all') }}>Show all news</button>
        </Empty>
      )}
      <ul aria-label="News" className="m-0 list-none p-0">
        {shown.map((n) => <NewsCard key={n.item.id} n={n} today={today} focused={n.item.id === focusId} />)}
      </ul>
      {list.length > 0 && <p className="px-3 pt-1 text-[11px] text-gray-500">The newest 20 items on FAP. Reposts count once; staff-only notices are hidden.</p>}
    </>
  )
}

function DocumentsPane() {
  const src = useSource<DocItem[]>(INFO_DOCUMENTS)
  useEffect(() => registerRefresh('info/news', () => void src.refresh()), [src.refresh])
  const docs = src.data ?? []
  return (
    <>
      <SourceBar state={src} text={`${docs.length} documents`} />
      {src.error && <div className="px-3"><Message tone="error">{src.error}</Message></div>}
      {!docs.length && !src.loading && (
        <Empty title="No documents read yet">
          <button type="button" className={button} onClick={() => void src.refresh()}>Read documents from FAP</button>
        </Empty>
      )}
      <ul aria-label="Documents" className="m-0 list-none p-0">
        {docs.map((d) => <DocCard key={d.id} d={d} />)}
      </ul>
    </>
  )
}

export function NewsView() {
  const focusId = useRouteId()
  const [pane, setPane] = useState<'news' | 'documents'>('news')
  useEffect(() => { if (focusId) setPane('news') }, [focusId])
  return (
    <div className="pb-3">
      <SubTabs label="News or documents" value={pane} onChange={setPane} items={[['news', 'News'], ['documents', 'Documents']]} />
      {pane === 'news' ? <NewsPane focusId={focusId} /> : <DocumentsPane />}
    </div>
  )
}
