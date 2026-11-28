import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

// Fixture pages keep FAP's <link> and <script> tags; happy-dom would request them from its default
// http://localhost:3000 origin and log ECONNREFUSED (F-28). Tests never need those files, so loading is off
// and a skipped file fires `load` as if it loaded. Vitest 2.1 types list fewer settings than the
// installed happy-dom 20 accepts (handleDisabledFileLoadingAsSuccess), so the settings are a named object;
// test/test-environment.test.ts checks that happy-dom applies them.
const happyDomSettings = {
  disableCSSFileLoading: true,
  disableJavaScriptFileLoading: true,
  handleDisabledFileLoadingAsSuccess: true,
}

export default defineConfig({
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  test: {
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx', 'tools/**/*.test.mjs'],
    css: false,
    environment: 'node',
    environmentOptions: { happyDOM: { settings: happyDomSettings } },
  },
})
