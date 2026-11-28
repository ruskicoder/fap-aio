// @vitest-environment happy-dom
// F-28: the test environment loads no external stylesheet or script from fixture pages, so a run never
// reaches for http://localhost:3000 (happy-dom's default origin) and logs no ECONNREFUSED.
import { describe, expect, it } from 'vitest'

function settle(el: HTMLLinkElement | HTMLScriptElement): Promise<string> {
  return new Promise((resolve) => {
    el.addEventListener('load', () => resolve('load'))
    el.addEventListener('error', () => resolve('error'))
  })
}

describe('happy-dom resource loading', () => {
  it('skips a stylesheet link and a script file as a fixture page carries them', async () => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = '/assets/vendor/jidox/css/app.min.css'
    const css = settle(link)
    document.head.append(link)
    const script = document.createElement('script')
    script.src = '/assets/vendor/jidox/js/app.min.js'
    const js = settle(script)
    document.head.append(script)
    expect(await Promise.all([css, js])).toEqual(['load', 'load'])
  })
})
