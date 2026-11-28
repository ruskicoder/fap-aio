---
id: guides.visual-regression
type: guide
status: draft
owner: unassigned
summary: "How to run, read and refresh the Playwright screenshot checks of FAP pages with themes, Classic layout and the docked panel."
traces: [APP-8.1]
---

# Visual regression checks

The checks are `test/visual/fap-pages.spec.ts` (APP-8.1; appearance R2.3, R2.4, R6.2). Playwright starts a Chrome for Testing binary with `dist/` loaded unpacked. Every `https://fap.fpt.edu.vn` request is answered from the anonymized fixtures in `test/fixtures/en`, and every other host is blocked. The FAP-AIO panel is masked in each screenshot, because the checks are about what the extension does to FAP's pages.

## Screens covered

| Screenshot | Page | State |
|---|---|---|
| `transcript-fap-default` | `/Report/Transcript` | FAP default |
| `transcript-preset-<id>` | `/Report/Transcript` | each of the eleven presets |
| `classic-home` | `/` | Classic layout: top navigation and link directory |
| `classic-grade`, `classic-grade-reports-open` | `/Report/Grade` | Classic layout, then the Reports menu open |
| `classic-grade-900-menu` | `/Report/Grade` at 900 px | Classic layout with the menu folded into one Menu button |
| `home-docked` | `/` | panel docked: the page narrowed by 400 px |

## Two runs

| Project | Styles | Baselines |
|---|---|---|
| `fixtures` | none: the fixture pages as committed, without FAP's CSS | committed in `test/visual/baselines/` |
| `fap-styles` | FAP's own stylesheets from the git-ignored `ignore/fap-styles/` | git-ignored `ignore/visual-baselines/` |

The `fap-styles` run is skipped with a notice while `ignore/fap-styles/` is absent. FAP's stylesheets are FAP's files: they are copied by hand from a signed-in browser session and never committed. Save each one under its site path, for example `ignore/fap-styles/assets/vendor/jidox/css/app.min.css` and `ignore/fap-styles/css/style.css`.

## Running

Chrome for Testing is required: branded Chrome no longer loads unpacked extensions from the command line.

```bash
npx @puppeteer/browsers install chrome@stable --path ignore/chrome
```

```bash
npm run build
```

```bash
CHROME_BIN=<path to the chrome binary> npm run test:visual
```

A failed comparison writes the expected, actual and diff images to `ignore/visual/results/`.

## Tolerance

A screenshot passes when at most 0.1% of its pixels differ (`maxDiffPixelRatio: 0.001`, per-pixel colour threshold 0.2, in `playwright.config.ts`). Repeated runs on one machine give identical pixels. A moved block, a changed column width or a recoloured surface fails; changing the Classic column from 1140 px to 1000 px failed two screenshots with about 1% of pixels different.

## Refreshing the baselines

Refresh only after a reviewed, intended change to a theme, the Classic layout or the dock narrowing.

1. Build the extension.

   ```bash
   npm run build
   ```

2. Write new baselines.

   ```bash
   CHROME_BIN=<path to the chrome binary> npm run test:visual:update
   ```

3. The update rewrites every baseline; unchanged screens keep identical bytes. Open every changed PNG in `test/visual/baselines/` and compare it with the previous version (`git diff --stat`, then an image viewer). Commit the new baselines with the change that caused them.

Baseline names end in the platform (`-linux.png`). Fonts differ between operating systems, so a first run on Windows or macOS writes its own baselines and reports them as missing. Review and commit those the same way.

## Release checklist step

Before the `v2.0.0` tag (gate G-RELEASE):

1. Run `npm run test:visual` on the release commit; both projects when `ignore/fap-styles/` holds current FAP stylesheets.
2. Look through every screenshot in `test/visual/baselines/` (and `ignore/visual-baselines/` for the styled run) for unreadable text, clipped menus and covered content.
3. Record the result and any accepted differences in the release test-run document.
