import { describe, expect, it } from 'vitest'
import { searchGoogle, type GoogleTab } from '../src/google'
import type { GooglePage, GoogleResultSeen } from '../src/google-page'
import type { GotoAnswer } from '../src/goto'
import { pageSaying, redirectTo, UNHEARD, UNHEARD_WHY } from './goto-answers'

function seen(host: string | null, title: string, href = `https://www.google.com/goto?url=${host}`): GoogleResultSeen {
  return { title, host, breadcrumb: '', snippet: `${title} snippet`, dateShown: null, href }
}

/** An incognito tab whose pages come in order, and whose /goto links are answered as listed: a redirect to an address, or the answer given. */
function fakeTab(pages: GooglePage[], answers: Record<string, string | GotoAnswer> = {}) {
  const opened: string[] = []
  const asked: string[] = []
  let consent = false
  const tab: GoogleTab = {
    open: async (url) => void opened.push(url),
    read: async () => pages.shift() ?? { kind: 'unreadable', title: 'nothing left' },
    readOverview: async () => ({ kind: 'none' }),
    rejectConsent: async () => {
      consent = true
      return true
    },
    resolve: async (href) => {
      asked.push(href)
      const answer = answers[href] ?? UNHEARD
      return typeof answer === 'string' ? redirectTo(answer) : answer
    },
  }
  return { tab, opened, asked, consented: () => consent }
}

const pauses = { page: async () => {}, link: async () => {} }

describe('searchGoogle', () => {
  it('follows each result the ask does not pass over, once, and keeps Google’s order', async () => {
    const zapier = seen('zapier.com', 'Best form apps')
    const { tab, opened, asked } = fakeTab(
      [
        { kind: 'results', results: [seen('www.reddit.com', 'A thread'), zapier, seen('fomr.io', 'Free builders')] },
        { kind: 'results', results: [zapier] },
      ],
      { [zapier.href]: 'https://zapier.com/blog/best-online-form-builder-software/' }
    )
    const answer = await searchGoogle(
      { queries: ['best form builder', 'form apps'], passOver: ['reddit.com'], known: [{ host: 'FOMR.io', title: 'free builders' }] },
      tab,
      pauses
    )
    expect(opened).toEqual([
      'https://www.google.com/search?q=best%20form%20builder&hl=en',
      'https://www.google.com/search?q=form%20apps&hl=en',
    ])
    expect(asked).toEqual([zapier.href])
    const [first, second] = answer.searches
    expect(first?.results.map((result) => [result.position, result.host, result.link])).toEqual([
      [1, 'www.reddit.com', { kind: 'skipped' }],
      [2, 'zapier.com', { kind: 'resolved', url: 'https://zapier.com/blog/best-online-form-builder-software/' }],
      [3, 'fomr.io', { kind: 'skipped' }],
    ])
    expect(second?.results[0]?.link).toEqual({ kind: 'resolved', url: 'https://zapier.com/blog/best-online-form-builder-software/' })
  })

  it('says why a link could not be followed, and takes a direct link as its own address', async () => {
    const lost = seen('fomr.io', 'Free builders')
    const direct = seen('tally.so', 'Best free builders', 'https://tally.so/help/best-free-online-form-builders')
    const { tab, asked } = fakeTab([{ kind: 'results', results: [lost, direct] }])
    const answer = await searchGoogle({ queries: ['q'], passOver: [], known: [] }, tab, pauses)
    expect(answer.searches[0]?.results.map((result) => result.link)).toEqual([
      { kind: 'unresolved', why: UNHEARD_WHY },
      { kind: 'resolved', url: 'https://tally.so/help/best-free-online-form-builders' },
    ])
    expect(asked).toEqual([lost.href])
  })

  it('takes a forum result’s host from where its link leads, reads a /url link’s address with no request, and drops a result with neither', async () => {
    const forum = seen(null, 'A thread', 'https://www.google.com/goto?url=forum')
    const lost = seen(null, 'Another thread', 'https://www.google.com/goto?url=lost')
    const carried = seen('tally.so', 'Free builders', 'https://www.google.com/url?q=https://tally.so/help/best&sa=U')
    const { tab, asked } = fakeTab([{ kind: 'results', results: [forum, lost, carried] }], {
      [forum.href]: 'https://www.reddit.com/r/Accounting/comments/abc/',
    })
    const answer = await searchGoogle({ queries: ['q'], passOver: [], known: [] }, tab, pauses)
    expect(answer.searches[0]?.results.map((result) => [result.position, result.host, result.link])).toEqual([
      [1, 'www.reddit.com', { kind: 'resolved', url: 'https://www.reddit.com/r/Accounting/comments/abc/' }],
      [3, 'tally.so', { kind: 'resolved', url: 'https://tally.so/help/best' }],
    ])
    expect(asked).toEqual([forum.href, lost.href])
  })

  it('answers a consent page with Reject all, then reads the results', async () => {
    const { tab, consented } = fakeTab([{ kind: 'consent' }, { kind: 'results', results: [] }])
    const answer = await searchGoogle({ queries: ['q'], passOver: [], known: [] }, tab, pauses)
    expect(consented()).toBe(true)
    expect(answer.searches).toEqual([{ query: 'q', results: [] }])
  })

  it('fails on Google’s check, and on a page that is not results, never reading it as none', async () => {
    await expect(searchGoogle({ queries: ['q'], passOver: [], known: [] }, fakeTab([{ kind: 'check' }]).tab, pauses)).rejects.toThrow(
      'Google asked to check this Chrome'
    )
    await expect(
      searchGoogle({ queries: ['q'], passOver: [], known: [] }, fakeTab([{ kind: 'unreadable', title: 'Oops' }]).tab, pauses)
    ).rejects.toThrow('Google showed "Oops" instead of its results for "q".')
  })

  it('fails when a link leads to Google’s check, never reading it as one result not followed', async () => {
    const result = seen('zapier.com', 'Best form apps')
    const { tab } = fakeTab([{ kind: 'results', results: [result] }], {
      [result.href]: 'https://www.google.com/sorry/index?continue=x',
    })
    await expect(searchGoogle({ queries: ['q'], passOver: [], known: [] }, tab, pauses)).rejects.toThrow(
      'Google asked to check this Chrome'
    )
  })

  it('follows a link Google answers with a page that sends its visitor on, and fails when that page is Google’s check', async () => {
    const result = seen('zapier.com', 'Best form apps')
    const sent = fakeTab([{ kind: 'results', results: [result] }], {
      [result.href]: pageSaying(`<noscript><meta http-equiv="refresh" content="0;URL='https://zapier.com/blog/best-apps/'"></noscript>`),
    })
    const answer = await searchGoogle({ queries: ['q'], passOver: [], known: [] }, sent.tab, pauses)
    expect(answer.searches[0]?.results[0]?.link).toEqual({ kind: 'resolved', url: 'https://zapier.com/blog/best-apps/' })
    const checked = fakeTab(
      [
        { kind: 'results', results: [result] },
        { kind: 'results', results: [] },
      ],
      {
        [result.href]: pageSaying('<form id="captcha-form"></form>'),
      }
    )
    await expect(searchGoogle({ queries: ['q', 'next'], passOver: [], known: [] }, checked.tab, pauses)).rejects.toThrow(
      'in an incognito window. A link was answered with it as a page. It was link 7 asked of its results page'
    )
    expect(checked.opened).toHaveLength(1)
  })
})
