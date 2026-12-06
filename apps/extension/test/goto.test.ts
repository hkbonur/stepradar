import { describe, expect, it } from 'vitest'
import { readGoto } from '../src/goto'
import { pageSaying, redirectTo, UNHEARD, UNHEARD_WHY } from './goto-answers'

const HREF = 'https://www.google.com/goto?url=CAESbgHEIkXX&gsessionid=Hom'

/** A redirect written as a page, the way Google's `/url` has long answered: a script that navigates, and a refresh for a browser that runs none. */
const SCRIPTED = `<script>window.googleJavaScriptRedirect=1</script><META name="referrer" content="origin"><script>var n={navigateTo:function(b,a,d){if(b!=a&&b.google){if(b.google.r){b.google.r=0;b.location.href=d;a.location.replace("about:blank");}}else{a.location.replace(d);}}};n.navigateTo(window.parent,window,"https:\\/\\/www.xero.com\\/uk\\/guides\\/client-onboarding\\/?a\\x3d1\\u0026b\\x3d2");</script>`

const REFRESH = `<noscript><META http-equiv="refresh" content="0;URL='https://www.sage.com/en-gb/blog/client-onboarding/?a=1&amp;b=2'"></noscript>`

const NOTICE = `<html><head><title>Redirect Notice</title></head><body><div>The page you were on is trying to send you to <a href="https://taxsimba.co.uk/guides/self-assessment-checklist?ref=a&amp;b=2">https://taxsimba.co.uk/guides/self-assessment-checklist</a>.</div><div>If you do not want to visit that page, you can <a href="https://www.google.com/search?q=x">return to the previous page</a>.</div></body></html>`

describe('readGoto', () => {
  it('takes the address a redirect names, Google’s check for one to /sorry, and no address from one back to Google', () => {
    expect(readGoto(HREF, redirectTo('https://zapier.com/blog/best-apps/'))).toEqual({
      kind: 'address',
      url: 'https://zapier.com/blog/best-apps/',
    })
    expect(readGoto(HREF, redirectTo('https://www.google.com/sorry/index?continue=x'))).toEqual({
      kind: 'check',
      met: 'A link redirected to it.',
    })
    expect(readGoto(HREF, redirectTo('https://www.google.com/search?q=x'))).toEqual({
      kind: 'none',
      why: 'Google’s link redirected to Google again (/search).',
    })
  })

  it('says a redirect the worker heard no address of', () => {
    expect(readGoto(HREF, UNHEARD)).toEqual({ kind: 'none', why: UNHEARD_WHY })
    expect(readGoto(HREF, { ...UNHEARD, heard: { status: 302, location: null } })).toEqual({
      kind: 'none',
      why: 'Google redirected its link, and the extension heard 302 with no address.',
    })
  })

  it('reads where a page sends its visitor: a refresh, a script that navigates, or the one link out of Google a notice shows', () => {
    expect(readGoto(HREF, pageSaying(REFRESH))).toEqual({
      kind: 'address',
      url: 'https://www.sage.com/en-gb/blog/client-onboarding/?a=1&b=2',
    })
    expect(readGoto(HREF, pageSaying(SCRIPTED))).toEqual({
      kind: 'address',
      url: 'https://www.xero.com/uk/guides/client-onboarding/?a=1&b=2',
    })
    expect(readGoto(HREF, pageSaying("<script>window.location.replace('https://caseron.co.uk/new-client-onboarding/')</script>"))).toEqual({
      kind: 'address',
      url: 'https://caseron.co.uk/new-client-onboarding/',
    })
    expect(readGoto(HREF, pageSaying(NOTICE))).toEqual({
      kind: 'address',
      url: 'https://taxsimba.co.uk/guides/self-assessment-checklist?ref=a&b=2',
    })
  })

  it('takes Google’s check as a page, or a page that sends its visitor to it, as the check, and says how it was met', () => {
    const when = 'It was link 7 asked of its results page, 11 s after that opened, and the results still show it.'
    const asPage = { kind: 'check', met: `A link was answered with it as a page. ${when}` }
    expect(readGoto(HREF, pageSaying('<body><form id="captcha-form" action="index" method="post"></form></body>'))).toEqual(asPage)
    expect(readGoto(HREF, pageSaying('<p>Our systems have detected unusual traffic from your computer network.</p>'))).toEqual(asPage)
    expect(readGoto(HREF, pageSaying('<meta http-equiv="refresh" content="0;url=/sorry/index?continue=x">'))).toEqual({
      kind: 'check',
      met: `A link was answered with a page that sends on to it. ${when}`,
    })
  })

  it('says a page that names no one address as it was seen, with when its link was asked', () => {
    const two =
      '<title>Before you go</title><p>Pick one &amp; go</p><a href="https://a.example/">A</a> <a href="https://b.example/">B</a><script>var a = 1</script>'
    expect(readGoto(HREF, pageSaying(two, false))).toEqual({
      kind: 'none',
      why:
        `Google answered its link with a page that names no address: 200, text/html; charset=UTF-8, ${two.length} characters, ` +
        'titled "Before you go", saying "Pick one & go A B", 1 script, 2 links and 0 forms. ' +
        'It was link 7 asked of its results page, 11 s after that opened, and the results no longer show it.',
    })
    const back = readGoto(HREF, pageSaying('<script>location.href="/search?q=x"</script>'))
    expect(back).toMatchObject({
      kind: 'none',
      why: expect.stringContaining('no title, no words, 1 script, 0 links and 0 forms. It was link 7'),
    })
    expect(back).toMatchObject({ why: expect.stringContaining('the results still show it.') })
  })
})
