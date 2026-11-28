// Appearance entry, run at document_start in the top frame (appearance design, "Early application").
import { startAppearance } from '../features/appearance/early'
import { registerClassicPart } from '../features/appearance/layout/classic/controller'
import { homePart, registerClassicSources } from '../features/appearance/layout/classic/home'
import { reportPart } from '../features/appearance/layout/classic/report'
import { topNavPart } from '../features/appearance/layout/classic/topnav'

// Classic layout parts (APP-7.2 to APP-7.4); the switch turns them on and off together. The top navigation
// goes first, so the sidebar is hidden only after the bar that replaces it is on the page.
registerClassicSources()
registerClassicPart(topNavPart)
registerClassicPart(homePart)
registerClassicPart(reportPart)
startAppearance()
