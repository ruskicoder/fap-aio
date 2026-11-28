import { runMigrations } from '../shared/storage/migrations'
import { registerMigrationSteps } from '../shared/storage/steps'
import { installRouter } from './router'
import { installTabs } from './tabs'
import { installStatus } from './status'
import { installBudget } from './budget-handlers'
import { installDataStore } from './data/db'
import { installDataHandlers } from './data/handlers'
import { installPermissions } from './permissions'
import { installDiagnostics } from './diagnostics'
import { installReminders } from './reminders'
import { installKeepAlive } from './keepalive'
import { installBgRefresh } from './bg-refresh'
import { installDataChannel } from './data-channel'
import { installEditorWindow } from './editor-window'
import { installPrintWindow } from './print-window'
import { installOverrides } from './data/overrides'
import { installFlmProbe } from './flm-probe'
import { installFlmRefresh } from './flm-refresh'

registerMigrationSteps()
installRouter()
installTabs()
installStatus()
installBudget()
installDataStore()
installDataHandlers()
installPermissions()
installDiagnostics()
installReminders()
installKeepAlive()
installBgRefresh()
installDataChannel()
installEditorWindow()
installPrintWindow()
installOverrides()
installFlmProbe()
installFlmRefresh()

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'update') void runMigrations()
})
