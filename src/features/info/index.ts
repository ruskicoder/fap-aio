// Info module: sources, the Info tab views (Subjects for now), settings, alerts and the tab side of the
// background refresh; analyzers live in analyze.ts, news.ts and lecturers.ts; the other views follow (INF-5).
import { addModule } from '../../content/modules'
import { registerView } from '../../content/panel/views'
import { registerInfoSources } from './sources'
import { SubjectsView } from './views/SubjectsView'
import { registerInfoSettings } from './settings'
import { wireInfoAlerts } from './alerts'
import { wireBackgroundRefresh } from './background'

export function registerInfoViews(): void {
  registerView({ tab: 'info', sub: 'subjects', label: 'Subjects', icon: 'search', component: async () => SubjectsView, lastSync: [{ label: 'Curriculum', key: 'cache:info.curriculum' }] })
  registerInfoSettings()
  wireInfoAlerts()
  wireBackgroundRefresh()
}

addModule({ id: 'info', registerSources: registerInfoSources, registerViews: registerInfoViews })
