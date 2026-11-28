// Shared browser for the visual checks (APP-8.1): one persistent Chrome profile with dist/ loaded unpacked,
// FAP answered from the anonymized fixtures, every other host blocked. Storage is seeded through the
// extension's service worker in the catalog's versioned shape before each page loads.
import { test as base, chromium, type BrowserContext, type Page, type Worker } from '@playwright/test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..', '..')
const dist = join(root, 'dist')
const fixtures = join(root, 'test', 'fixtures', 'en')
/** FAP's own stylesheets, copied by hand from the live site; never committed. */
export const FAP_STYLES = join(root, 'ignore', 'fap-styles')

const PAGES: Record<string, string> = {
  '/': 'home.html',
  '/Home': 'home.html',
  '/Report/Grade': 'grade.html',
  '/Report/Transcript': 'transcript.html',
}
const TYPES: Record<string, string> = { '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' }

/** A file under ignore/fap-styles/ for a FAP asset path, when the styled run is on. */
function styleFile(path: string, styled: boolean): string | null {
  if (!styled) return null
  const f = normalize(join(FAP_STYLES, decodeURIComponent(path)))
  return f.startsWith(FAP_STYLES) && existsSync(f) ? f : null
}

type Seed = Record<string, unknown>
/** The catalog's versioned shape (src/shared/storage/catalog.ts); the versions match the catalog entries. */
const VERSIONS: Record<string, number> = { settings: 1, 'panel.state': 2, 'panel.prefs': 1, 'appearance.active': 1 }
export const versioned = (seed: Seed) =>
  Object.fromEntries(Object.entries(seed).map(([k, data]) => [k, { schemaVersion: VERSIONS[k] ?? 1, updatedAt: 0, data }]))

export const PREFS_DONE = { pageAware: true, keybinds: {}, recents: [], firstRun: 'done', docked: 'narrow' }
/** The panel minimized to its edge tab, so the FAP page is in full view. */
export const PANEL_MINIMIZED = { mode: 'floating', floating: { x: 1032, y: 292, width: 400, height: 600 }, dockedWidth: 400, collapsed: true, route: { tab: 'today' }, density: 'comfortable' }

export interface Ext { context: BrowserContext; styled: boolean }

async function serviceWorker(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker')
}

export const test = base.extend<{ fap: (path: string, seed: Seed) => Promise<Page> }, { ext: Ext }>({
  ext: [async ({ browserName: _ }, use, info) => {
    const exe = process.env.CHROME_BIN
    if (!exe || !existsSync(exe)) throw new Error('Set CHROME_BIN to a Chrome for Testing or Chromium binary (branded Chrome does not load unpacked extensions from the command line).')
    if (!existsSync(join(dist, 'manifest.json'))) throw new Error('Run npm run build first: the checks load dist/ unpacked.')
    const styled = info.project.name === 'fap-styles'
    const profile = join(root, 'ignore', 'visual', `profile-${info.project.name}`)
    rmSync(profile, { recursive: true, force: true })
    const context = await chromium.launchPersistentContext(profile, {
      executablePath: exe,
      headless: true,
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--disable-background-networking', '--disable-component-update', '--hide-scrollbars'],
    })
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.protocol === 'chrome-extension:' || url.protocol === 'data:') return route.continue()
      if (url.host !== 'fap.fpt.edu.vn') return route.abort('blockedbyclient')
      const page = PAGES[url.pathname]
      if (page && !url.search) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: readFileSync(join(fixtures, page), 'utf8') })
      const asset = styleFile(url.pathname, styled)
      if (asset) return route.fulfill({ status: 200, contentType: TYPES[extname(asset)] ?? 'application/octet-stream', body: readFileSync(asset) })
      return route.fulfill({ status: 404, contentType: 'text/html; charset=utf-8', body: readFileSync(join(fixtures, 'not-found.html'), 'utf8') })
    })
    await serviceWorker(context)
    await use({ context, styled })
    await context.close()
  }, { scope: 'worker' }],

  fap: async ({ ext }, use) => {
    const pages: Page[] = []
    await use(async (path, seed) => {
      const sw = await serviceWorker(ext.context)
      await sw.evaluate(async (items) => { await chrome.storage.local.clear(); await chrome.storage.local.set(items) }, versioned(seed))
      const page = await ext.context.newPage()
      pages.push(page)
      await page.goto(`https://fap.fpt.edu.vn${path}`)
      await page.waitForFunction(() => !!document.getElementById('fap-aio-root'))
      return page
    })
    for (const p of pages) await p.close()
  },
})

export { expect } from '@playwright/test'
