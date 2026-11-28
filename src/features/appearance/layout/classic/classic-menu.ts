// The Classic top navigation's menu model (appearance R6.2, R6.3, R6.9; design, ClassicLayout): the old FAP
// groups with the v2 route of each entry, built from docs/20-architecture/fap-v2/route-map.md and the v2
// sidebar. At runtime the table is joined with FAP's own sidebar links (`.side-nav a[href]`): labels come
// from FAP, so the menu keeps FAP's language, and routes FAP does not show are dropped. Sidebar links the
// table does not know go to the end of Information, so hiding the sidebar never hides a FAP page.

export interface MenuEntry {
  route: string
  /** English label, used only when FAP's link has no text. */
  label: string
}
export interface MenuGroupDef { id: string; title: string; entries: readonly MenuEntry[] }

/** Home is a plain link; the others open a list. Coursera has no v2 route yet, so it is always dropped. */
export const CLASSIC_MENU: readonly MenuGroupDef[] = [
  { id: 'home', title: 'Home', entries: [{ route: '/', label: 'Home' }] },
  { id: 'news', title: 'News', entries: [
    { route: '/News', label: 'News' }, { route: '/Document', label: 'Documents' }, { route: '/Document/DrivePdf', label: 'User guide' },
  ] },
  { id: 'applications', title: 'Procedures and applications', entries: [
    { route: '/Application/Catalog', label: 'Submit application' }, { route: '/Application', label: 'View applications' },
    { route: '/CrossClassChange', label: 'Cross-class exchange' }, { route: '/Wishlist/Register', label: 'Register wishlist' },
    { route: '/Wishlist', label: 'Wishlist list' }, { route: '/StartupGroup/Add', label: 'Submit startup application' },
    { route: '/StartupGroup', label: 'My startup applications' },
  ] },
  { id: 'lookup', title: 'Lookup', entries: [
    { route: '/WeeklyTimetable', label: 'Timetable' }, { route: '/ExamSchedule', label: 'Exam schedule' },
    { route: '/Subject', label: 'Subjects' }, { route: '/Curriculum', label: 'Curriculum' }, { route: '/MyCertificates', label: 'Certificates' },
  ] },
  { id: 'reports', title: 'Reports', entries: [
    { route: '/Report/Attendance', label: 'Attendance report' }, { route: '/Report/Grade', label: 'Grade report' },
    { route: '/Report/Transcript', label: 'Academic transcript' }, { route: '/Report/OjtConditions', label: 'OJT eligibility conditions' },
    { route: '/Report/ThesisConditions', label: 'Thesis eligibility conditions' }, { route: '/Transaction', label: 'Transaction history' },
    { route: '/FyeCheckInLog', label: 'Check-in log' },
  ] },
  { id: 'coursera', title: 'Coursera', entries: [] },
  { id: 'information', title: 'Information', entries: [
    { route: '/Account', label: 'Personal information' }, { route: '/StudentProfile', label: 'Update profile' },
    { route: '/ShoppingCart', label: 'Payment of amounts due' }, { route: '/CoursePendingPayment', label: 'Course enrollment fees' },
    { route: '/FyeMentorFeedback', label: 'Mentor feedback' },
  ] },
]

/** FAP's sidebar: route to link text, first labelled occurrence wins, site-relative links only. */
export function sidebarLabels(doc: Document): Map<string, string> {
  const labels = new Map<string, string>()
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('.side-nav a[href]')) {
    const href = a.getAttribute('href') ?? ''
    if (!href.startsWith('/') || href.startsWith('//') || labels.has(href)) continue
    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (text) labels.set(href, text)
  }
  return labels
}

export interface MenuLink { label: string; href: string }
export interface MenuGroup { id: string; title: string; links: MenuLink[] }

/** The menu for this page; empty when FAP's sidebar has no links (layout changed, the sidebar stays). */
export function classicMenu(doc: Document): MenuGroup[] {
  const labels = sidebarLabels(doc)
  if (!labels.size) return []
  const known = new Set(CLASSIC_MENU.flatMap((g) => g.entries.map((e) => e.route)))
  const groups = CLASSIC_MENU.map((g) => ({
    id: g.id,
    title: g.title,
    links: g.entries
      .filter((e) => e.route === '/' || labels.has(e.route))
      .map((e) => ({ label: labels.get(e.route) ?? e.label, href: e.route })),
  }))
  const extra = [...labels].filter(([href]) => !known.has(href)).map(([href, label]) => ({ label, href }))
  groups.find((g) => g.id === 'information')!.links.push(...extra)
  return groups.filter((g) => g.links.length > 0)
}

/** True when `href` is the page at `path` (query and trailing slash ignored, case-insensitive). */
export function isCurrent(href: string, path: string): boolean {
  const norm = (p: string) => (p.split(/[?#]/)[0] ?? '').replace(/\/+$/, '').toLowerCase() || '/'
  const h = norm(href)
  const p = norm(path)
  return h === p || (h === '/' && p === '/home')
}
