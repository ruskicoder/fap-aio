// Info records (info design, "Data Models").
export interface Unread { hasUnread: boolean }

export interface Notice {
  id: string
  linkUrl: string
  sourceCode: string
  isRead: boolean
  title: string
  /** As FAP shows it, `dd/MM/yyyy HH:mm`. */
  time: string
}

export interface CurriculumRow {
  no: number | null
  code: string
  name: string
  term: number | null
  prerequisites: string[]
  replacements: string[]
  /** Not in FAP's curriculum table as captured; filled from the FLM rubric where needed. */
  credits: number | null
  /** FAP's /Subject/Detail/{guid} link when the row carries one (R2.3). */
  detailUrl: string | null
}

/** FAP's capstone card on /Account (info R10). Absent fields are null. */
export interface Capstone { titleEn: string | null; titleVi: string | null; updatedOn: string | null }

/** One row of FAP's /News list (info R7.1). Dates are `yyyy-mm-ddTHH:mm` when FAP's text could be read, else ''. */
export interface NewsItem {
  id: string
  title: string
  /** FAP's news type; '' when FAP shows none. */
  type: string
  createdAt: string
  /** The created date as FAP shows it, kept for display when it cannot be read. */
  createdText: string
  expiresAt: string | null
  pinned: boolean
  url: string
}

/** One attachment on a news detail page, opened through FAP's own page (the CDN flow needs it). */
export interface NewsAttachment { name: string; fileRef: string }

/** What a /News/Detail page adds (info R7.6): campus, expiry, the body deadline, links and attachments. */
export interface NewsDetailPage {
  campus: string | null
  expires: string | null
  links: string[]
  attachments: NewsAttachment[]
  /** Body text, whitespace collapsed and capped, for subject codes in the personalization step. */
  body: string
}

/** One row of FAP's /Document list (info R7.2). */
export interface DocItem {
  id: string
  name: string
  type: string
  createdAt: string
  createdText: string
  url: string
  /** A direct file link when FAP gives one; files behind FAP's CDN open from the detail page. */
  fileUrl: string | null
  audience: string
}

/** One course's attendance in the shape of the info design (`CourseAttendance`), built from the GRD-7.4 sheet. */
export interface CourseAttendance {
  courseId: string
  termId: string
  code: string
  group: string
  rows: { date: string; slot: string; room: string; lecturer: string | null; status: string }[]
  total: number
  absent: number
  notYet: number
  exempt: number
}
