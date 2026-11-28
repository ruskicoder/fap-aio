// News family groups for the News filter (info R7.10): Action needed, Exams, Results, Schedule, Opportunities
// and Other, over the families of data/news/news-rules.json. A family missing here (a newer rules file)
// falls into Other.
export const NEWS_GROUPS = ['action', 'exams', 'results', 'schedule', 'opportunities', 'other'] as const
export type NewsGroup = (typeof NEWS_GROUPS)[number]
export const NEWS_GROUP_LABELS: Record<NewsGroup, string> = {
  action: 'Action needed', exams: 'Exams', results: 'Results', schedule: 'Schedule', opportunities: 'Opportunities', other: 'Other',
}

const FAMILY_GROUP: Record<string, NewsGroup> = {
  tuition: 'action', 'course-registration': 'action', 'attendance-exemption': 'action', 'academic-procedure': 'action',
  'health-insurance': 'action', thesis: 'action', graduation: 'action', 'mandatory-program': 'action', 'student-card': 'action',
  'exam-eligibility': 'exams', 'exam-registration': 'exams', 'exam-schedule': 'exams', 'mock-exam': 'exams', 'exam-guidance': 'exams',
  results: 'results',
  'class-mode': 'schedule', 'timetable-change': 'schedule', 'curriculum-change': 'schedule', textbooks: 'schedule', 'coursera-guidance': 'schedule',
  opportunity: 'opportunities', 'skills-course': 'opportunities',
}

/** The groups an item belongs to, in the filter order; Other when none of its families has a group. */
export function groupsOf(families: string[]): NewsGroup[] {
  const set = new Set(families.map((f) => FAMILY_GROUP[f]).filter((g): g is NewsGroup => !!g))
  return set.size ? NEWS_GROUPS.filter((g) => set.has(g)) : ['other']
}
