// Visual regression checks (APP-8.1; appearance R2.3, R2.4, R6.2; docs/80-guides/visual-regression.md).
// Playwright drives the Chrome for Testing binary named by CHROME_BIN with dist/ loaded unpacked, and
// answers every https://fap.fpt.edu.vn request from the anonymized fixtures in test/fixtures/en.
// Baselines of the fixture pages are committed under test/visual/baselines/; the run with FAP's own
// stylesheets (git-ignored ignore/fap-styles/) keeps its baselines in ignore/visual-baselines/.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/visual',
  testMatch: '*.spec.ts',
  outputDir: 'ignore/visual/results',
  // One browser with the extension loaded; the tests share it and run in order.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  reporter: [['list']],
  expect: {
    toHaveScreenshot: {
      // Small tolerance: anti-aliasing noise passes, a moved or recoloured block fails.
      maxDiffPixelRatio: 0.005,
      threshold: 0.2,
      animations: 'disabled',
      caret: 'hide',
    },
  },
  projects: [
    { name: 'fixtures', snapshotPathTemplate: '{testDir}/baselines/{arg}-{platform}{ext}' },
    { name: 'fap-styles', snapshotPathTemplate: 'ignore/visual-baselines/{arg}-{platform}{ext}' },
  ],
})
