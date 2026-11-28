// Info sources (info design, "Sources"; core R4.4): unread flag (2 min), bell list (10 min, partial), the
// curriculum (24 h), the account page for the capstone card (6 h; info R10.1), and from INF-1.2 the first news
// page (10 min), news details (7 days), the first documents page (6 h) and the attendance of a term's courses.
import { register } from '../../content/fap/registry'
import { GRADES_ATTENDANCE, GRADES_ATTENDANCE_TERM } from '../grades/sources'
import { parseBell, parseCapstone, parseCurriculum, parseDocuments, parseNewsDetail, parseNewsList, parseUnread } from './parse'
import type { Capstone, CurriculumRow, DocItem, NewsDetailPage, NewsItem, Notice, Unread } from './types'

export const INFO_UNREAD = 'info.unread'
export const INFO_BELL = 'info.bell'
export const INFO_CURRICULUM = 'info.curriculum'
export const INFO_ACCOUNT = 'info.account'
export const INFO_NEWS = 'info.news'
export const INFO_NEWS_DETAIL = 'info.newsDetail'
export const INFO_DOCUMENTS = 'info.documents'
/**
 * The attendance sources of the info design (`info.attendanceCourses` from `#attendance-report-course`, 6 h;
 * `info.attendance`, the course partial, 30 min) are the GRD-7.4 sources: same routes, lifetimes and parser,
 * one cache, so Grades, Attendance and the info module never read a page twice.
 */
export const INFO_ATTENDANCE_COURSES = GRADES_ATTENDANCE_TERM
export const INFO_ATTENDANCE = GRADES_ATTENDANCE

const MIN = 60_000
export const NEWS_PATH = '/News?pageIndex=1&pageSize=20&SortBy=CreatedAt&IsDesc=true'
export const DOCUMENTS_PATH = '/Document?pageIndex=1&pageSize=20&SortBy=CreatedAt&IsDesc=true'

export function registerInfoSources(): void {
  register<Unread>({ id: INFO_UNREAD, route: () => '/Notification/UnreadCount', partial: false, json: (v) => parseUnread(v), cacheTtlMs: 2 * MIN })
  register<Notice[]>({ id: INFO_BELL, route: () => '/Notification/BellList?pageIndex=1&pageSize=10', partial: true, parse: (doc) => parseBell(doc), cacheTtlMs: 10 * MIN })
  register<Capstone | null>({ id: INFO_ACCOUNT, route: () => '/Account', partial: false, parse: (doc) => parseCapstone(doc), cacheTtlMs: 6 * 60 * MIN })
  register<CurriculumRow[]>({ id: INFO_CURRICULUM, route: () => '/Curriculum', partial: false, parse: (doc) => parseCurriculum(doc), cacheTtlMs: 24 * 60 * MIN })
  register<NewsItem[]>({ id: INFO_NEWS, route: () => NEWS_PATH, partial: false, parse: (doc) => parseNewsList(doc), cacheTtlMs: 10 * MIN })
  register<NewsDetailPage>({ id: INFO_NEWS_DETAIL, route: (p) => `/News/Detail/${encodeURIComponent(p.id ?? '')}`, partial: false, parse: (doc) => parseNewsDetail(doc), cacheTtlMs: 7 * 24 * 60 * MIN })
  register<DocItem[]>({ id: INFO_DOCUMENTS, route: () => DOCUMENTS_PATH, partial: false, parse: (doc) => parseDocuments(doc), cacheTtlMs: 6 * 60 * MIN })
}
