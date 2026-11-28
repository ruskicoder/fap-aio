// Info module: sources, the Info views (Subjects, Lecturers, News, Status), the exams overview in Schedule,
// Exams, Today providers, settings, alerts and the tab side of the background refresh; analyzers live in
// analyze.ts, news.ts and lecturers.ts.
import { addModule } from '../../content/modules'
import { registerView } from '../../content/panel/views'
import { registerInfoSources } from './sources'
import { SubjectsView } from './views/SubjectsView'
import { LecturersView } from './views/LecturersView'
import { NewsView } from './views/NewsView'
import { StatusView } from './views/StatusView'
import { ExamFooter, ExamTags } from './views/ExamExtras'
import { setExamExtras } from '../scheduler/views/ExamsView'
import { registerInfoSettings } from './settings'
import { wireInfoAlerts } from './alerts'
import { wireBackgroundRefresh } from './background'
import { registerInfoToday } from './today'

export function registerInfoViews(): void {
  registerView({ tab: 'info', sub: 'subjects', label: 'Subjects', icon: 'search', component: async () => SubjectsView, lastSync: [{ label: 'Curriculum', key: 'cache:info.curriculum' }] })
  registerView({ tab: 'info', sub: 'lecturers', label: 'Lecturers', icon: 'info', component: async () => LecturersView, lastSync: [{ label: 'Classes', key: 'timetable' }] })
  registerView({ tab: 'info', sub: 'news', label: 'News', icon: 'info', component: async () => NewsView, lastSync: [{ label: 'News', key: 'cache:info.news' }] })
  registerView({ tab: 'info', sub: 'status', label: 'Status', icon: 'info', component: async () => StatusView, lastSync: [{ label: 'Courses', key: 'cache:grades.markSheet' }, { label: 'Notifications', key: 'cache:info.bell' }] })
  setExamExtras({ Tags: ExamTags, Footer: ExamFooter })
  registerInfoSettings()
  registerInfoToday()
  wireInfoAlerts()
  wireBackgroundRefresh()
}

addModule({ id: 'info', registerSources: registerInfoSources, registerViews: registerInfoViews })
