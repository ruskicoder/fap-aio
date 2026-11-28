// Visual regression checks (APP-8.1; appearance R2.3, R2.4, R6.2, R6.4; panel-ux R1.5): screenshots of the
// fixture pages under FAP default, each of the eleven presets, the Classic layout and the docked page
// narrowing, compared with committed baselines within a small pixel tolerance. The FAP-AIO panel itself is
// masked: these checks are about what the extension does to FAP's pages. Refresh: npm run test:visual:update.
import { existsSync } from 'node:fs'
import { PRESETS } from '../../src/features/appearance/themes/presets'
import { toActiveStyle } from '../../src/features/appearance/themes/model'
import { FAP_STYLES, PANEL_MINIMIZED, PREFS_DONE, expect, test } from './harness'
import type { Page } from '@playwright/test'

const CLASSIC = { 'appearance.layout.classic': true }
const FAP_DEFAULT = { active: { mode: 'fap-default' }, safeMode: false }
const base = { 'panel.prefs': PREFS_DONE, 'panel.state': PANEL_MINIMIZED }
const panel = (page: Page) => [page.locator('#fap-aio-root')]
const classicBar = (page: Page) => page.locator('[data-fap-aio-classic="classic-topnav"]')
// The transcript tables, cards and badges, which the presets restyle; without FAP's CSS they sit below the menus.
const toContent = (page: Page) => page.locator('.content-page').evaluate((el) => el.scrollIntoView({ block: 'start' }))

test.beforeEach(({ ext: _ }, info) => {
  // FAP's stylesheets come from the live site and are never committed; without them the styled run is skipped.
  test.skip(info.project.name === 'fap-styles' && !existsSync(FAP_STYLES), 'FAP stylesheets absent: copy them into ignore/fap-styles/ (see docs/80-guides/visual-regression.md) to run the styled screenshots')
})

test('FAP default on the transcript', async ({ fap }) => {
  const page = await fap('/Report/Transcript', { ...base, 'appearance.active': FAP_DEFAULT })
  await expect(page.locator('html')).not.toHaveAttribute('data-bs-theme', /dark/)
  await toContent(page)
  await expect(page).toHaveScreenshot('transcript-fap-default.png', { mask: panel(page) })
})

for (const preset of PRESETS) {
  const { theme } = preset
  test(`preset ${theme.name} on the transcript`, async ({ fap }) => {
    const page = await fap('/Report/Transcript', { ...base, 'appearance.active': { active: { mode: 'single', style: toActiveStyle(theme) }, safeMode: false } })
    await expect(page.locator('html')).toHaveAttribute('data-bs-theme', theme.mode)
    await toContent(page)
    await expect(page).toHaveScreenshot(`transcript-preset-${theme.id}.png`, { mask: panel(page) })
  })
}

test('Classic layout on the home page', async ({ fap }) => {
  const page = await fap('/', { ...base, 'appearance.active': FAP_DEFAULT, settings: CLASSIC })
  await expect(classicBar(page)).toBeAttached()
  await expect(page.locator('[data-fap-aio-classic="home-directory"]')).toBeAttached()
  await expect(page).toHaveScreenshot('classic-home.png', { mask: panel(page) })
})

test('Classic layout on the grade report with the Reports menu open', async ({ fap }) => {
  const page = await fap('/Report/Grade', { ...base, 'appearance.active': FAP_DEFAULT, settings: CLASSIC })
  await expect(classicBar(page)).toBeAttached()
  await expect(page).toHaveScreenshot('classic-grade.png', { mask: panel(page) })
  await classicBar(page).getByRole('button', { name: 'Reports' }).click()
  await expect(classicBar(page).getByRole('link', { name: 'Academic transcript' })).toBeVisible()
  await expect(page).toHaveScreenshot('classic-grade-reports-open.png', { mask: panel(page) })
})

test('Classic layout folds the menu into one button in a narrow window', async ({ fap }) => {
  const page = await fap('/Report/Grade', { ...base, 'appearance.active': FAP_DEFAULT, settings: CLASSIC })
  await page.setViewportSize({ width: 900, height: 800 })
  const menu = classicBar(page).getByRole('button', { name: 'Menu' })
  await expect(menu).toBeVisible()
  await menu.click()
  await expect(classicBar(page).getByRole('link', { name: 'Grade report' })).toBeVisible()
  await expect(page).toHaveScreenshot('classic-grade-900-menu.png', { mask: panel(page) })
  await page.setViewportSize({ width: 1440, height: 900 })
})

test('the docked panel narrows the home page', async ({ fap }) => {
  const page = await fap('/', { ...base, 'appearance.active': FAP_DEFAULT, 'panel.state': { ...PANEL_MINIMIZED, mode: 'docked', collapsed: false } })
  await expect(page.locator('html')).toHaveClass(/fap-aio-docked/)
  const margin = await page.evaluate(() => getComputedStyle(document.body).marginRight)
  expect(margin).toBe('400px')
  await expect(page).toHaveScreenshot('home-docked.png', { mask: panel(page) })
})
