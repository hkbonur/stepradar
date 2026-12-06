// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askGoto, readGooglePage, rejectConsent } from '../src/google-page'

/** happy-dom's own controls on the test window, which its types do not put on `window`. */
function setURL(url: string): void {
  ;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url)
}

function open(html: string, url: string): void {
  setURL(url)
  document.documentElement.innerHTML = html
}

const RESULTS = readFileSync(join(import.meta.dirname, 'fixtures', 'google-results.html'), 'utf-8')

describe('readGooglePage', () => {
  it('reads each result under #rso as shown signed out: title, host and breadcrumb, snippet, date and its /goto link, a forum’s with no host', () => {
    open(RESULTS, 'https://www.google.com/search?q=best+form+builder+for+accountants&hl=en')
    const page = readGooglePage()
    if (page.kind !== 'results') throw new Error(`read ${page.kind}`)
    expect(page.results.map((result) => result.host)).toEqual(['zapier.com', 'fomr.io', 'www.typeform.com', null])
    expect(page.results[0]).toEqual({
      title: 'The 11 best online form builder apps in 2026',
      host: 'zapier.com',
      breadcrumb: 'App picks › Best apps',
      snippet: 'Google Forms for quickly creating forms for free. Jotform for building a form from a template.',
      dateShown: '15 Sept 2026',
      href: 'https://www.google.com/goto?url=CAESbgHEIkXXzapier&gsessionid=Hom',
    })
    expect(page.results[2]?.breadcrumb).toBe('')
    expect(page.results[3]).toMatchObject({ title: 'A forum thread', host: null })
    expect(page.results[1]?.dateShown).toBeNull()
  })

  it('tells Google’s check, its consent page and a page it does not know apart from results', () => {
    open('<body><form id="captcha-form"></form></body>', 'https://www.google.com/sorry/index?continue=x')
    expect(readGooglePage()).toEqual({ kind: 'check' })
    open(
      '<body><form action="https://consent.google.com/save"><button>Reject all</button></form></body>',
      'https://www.google.com/search?q=x'
    )
    expect(readGooglePage()).toEqual({ kind: 'consent' })
    open('<head><title>Something else</title></head><body></body>', 'https://www.google.com/search?q=x')
    expect(readGooglePage()).toEqual({ kind: 'unreadable', title: 'Something else' })
    open('<body><p>Your search - zxqv - did not match any documents.</p></body>', 'https://www.google.com/search?q=zxqv')
    expect(readGooglePage()).toEqual({ kind: 'results', results: [] })
  })
})

describe('rejectConsent', () => {
  it('finds Reject all, never Accept all, and presses it only when asked', async () => {
    open('<body><button>Accept all</button><button> Reject all </button></body>', 'https://consent.google.com/m?continue=x')
    const pressed: string[] = []
    for (const button of document.querySelectorAll('button'))
      button.addEventListener('click', () => pressed.push(button.textContent.trim()))
    expect(rejectConsent(false)).toBe(true)
    expect(pressed).toEqual([])
    expect(rejectConsent(true)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(pressed).toEqual(['Reject all'])
    open('<body><button>Accept all</button></body>', 'https://consent.google.com/m')
    expect(rejectConsent(true)).toBe(false)
  })
})

describe('askGoto', () => {
  const href = 'https://www.google.com/goto?url=CAESbgHEIkXXzapier&gsessionid=Hom'

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks for the link without following it, and says a redirect as one it cannot read', async () => {
    const fetched = vi.fn(async () => ({ type: 'opaqueredirect' }))
    vi.stubGlobal('fetch', fetched)
    expect(await askGoto(href)).toEqual({ kind: 'redirect' })
    expect(fetched).toHaveBeenCalledWith(href, { redirect: 'manual', credentials: 'include' })
  })

  it('reads a page Google answers with instead, and says whether the results still show the link', async () => {
    const body = `<title>Redirect Notice</title>${'x'.repeat(200_000)}`
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } }))
    )
    open(RESULTS, 'https://www.google.com/search?q=best+form+builder+for+accountants&hl=en')
    const shown = await askGoto(href)
    expect(shown).toMatchObject({ kind: 'page', status: 200, contentType: 'text/html; charset=UTF-8', length: body.length, shown: true })
    if (shown.kind !== 'page') throw new Error(`saw ${shown.kind}`)
    expect(shown.text).toHaveLength(200_000)
    expect(shown.text.startsWith('<title>Redirect Notice</title>')).toBe(true)
    expect(await askGoto('https://www.google.com/goto?url=gone')).toMatchObject({ kind: 'page', shown: false })
  })
})
