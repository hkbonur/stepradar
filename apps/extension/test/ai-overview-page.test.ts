// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readAiOverview } from '../src/ai-overview-page'

/** happy-dom's own controls on the test window, which its types do not put on `window`. */
function setURL(url: string): void {
  ;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url)
}

function open(html: string): void {
  setURL('https://www.google.com/search?q=n8n+form+builder&hl=en')
  document.documentElement.innerHTML = html
}

const OVERVIEW = readFileSync(join(import.meta.dirname, 'fixtures', 'google-ai-overview.html'), 'utf-8')

describe('readAiOverview', () => {
  it('reads the answer without its citation chips, quote cards and video cards, and every page it links once, by the best title shown', () => {
    open(OVERVIEW)
    const page = readAiOverview()
    if (page.kind !== 'shown') throw new Error(`read ${page.kind}`)
    expect(page.text).not.toMatch(/Tally|Highlight|\+1|Typeform|webhook|9m|months ago|YouTube|\u2060/)
    expect(page.text).toContain('Jotform')
    expect(page.text).toContain('Best Form Builders with n8n guide')
    expect(page.citations).toEqual([
      { title: 'Tally Forms', href: 'https://www.google.com/goto?url=CAESchiptally' },
      { title: 'Best Form Builders with n8n Integration', href: 'https://www.google.com/goto?url=CAESlist' },
      { title: '“A form builder that sends each answer to a webhook.”', href: 'https://www.google.com/goto?url=CAESquote' },
      { title: 'Form builder for n8n - Reddit', href: 'https://www.google.com/goto?url=CAESreddit' },
    ])
  })

  it('tells no AI Overview from one Google has not started or not finished writing', () => {
    open('<body><div id="rso"></div></body>')
    expect(readAiOverview()).toEqual({ kind: 'none' })
    open(OVERVIEW)
    document.querySelector<HTMLElement>('[data-aioc]')?.style.setProperty('display', 'none')
    expect(readAiOverview()).toEqual({ kind: 'writing' })
    open(OVERVIEW)
    document.querySelector('[aria-label="Good response"]')?.remove()
    expect(readAiOverview()).toEqual({ kind: 'writing' })
  })
})
