import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { jotformReader } from './jotform'
import { READER_USER_AGENT, politeFetcher, postText } from './page'
import { typeformReader } from './typeform'

/** A page saved from the site on 2026-11-24, trimmed, its askers renamed (fixtures/). */
function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
}

/** The site's pages by address; any other is a 404. Returns what was asked, with the headers each was asked with. */
function stubSite(pages: Record<string, string | number>) {
  const asked: { url: string; headers: Record<string, string> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      asked.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) })
      const page = pages[url]
      if (page === undefined) return new Response('not found', { status: 404 })
      if (typeof page === 'number') return new Response('', { status: page })
      return new Response(page, { headers: { 'content-type': 'text/html' } })
    })
  )
  return asked
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('reading pages politely', () => {
  it('waits between two pages of a site, under a name that is no person’s', async () => {
    vi.useFakeTimers({ now: 0 })
    const asked = stubSite({ 'https://a.test/1': 'one', 'https://a.test/2': 'two' })
    const fetchPage = politeFetcher('A', 3_000)
    expect(await fetchPage('https://a.test/1')).toBe('one')
    const second = fetchPage('https://a.test/2')
    await vi.advanceTimersByTimeAsync(2_900)
    expect(asked).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(await second).toBe('two')
    expect(asked.map((ask) => ask.headers['user-agent'])).toEqual([READER_USER_AGENT, READER_USER_AGENT])
    expect(READER_USER_AGENT).toBe('Stepradar/1 (a local tool that reads public pages, signed in nowhere)')
  })

  it('takes a page gone as nothing, and refuses one the site will not serve, with what it answered', async () => {
    stubSite({ 'https://a.test/down': 503 })
    const fetchPage = politeFetcher('A', 0)
    expect(await fetchPage('https://a.test/gone')).toBeNull()
    await expect(fetchPage('https://a.test/down')).rejects.toThrow('A could not be read: it answered 503.')
  })
})

describe('Jotform answers', () => {
  const reader = () => jotformReader(politeFetcher('Jotform answers', 0))

  it('lists the questions of a listing page in its order, the first page at /answers/ and the next by number', async () => {
    const asked = stubSite({
      'https://www.jotform.com/answers/': fixture('jotform-answers.html'),
      'https://www.jotform.com/answers/?page=2': fixture('jotform-answers.html'),
    })
    const listed = await reader().listing(1)
    expect(listed.map((question) => question.externalId)).toEqual(['43511761', '43535451', '43534131', '43533601'])
    expect(listed[0]?.url).toBe(
      'https://www.jotform.com/answers/43511761-can-jotform-workflows-handle-complete-maintenance-monitoring-automation'
    )
    await reader().listing(2)
    expect(asked.map((ask) => ask.url)).toEqual(['https://www.jotform.com/answers/', 'https://www.jotform.com/answers/?page=2'])
  })

  it('refuses a listing that shows no list of questions, since its page changed', async () => {
    stubSite({ 'https://www.jotform.com/answers/': '<html><body><p>Welcome</p></body></html>' })
    await expect(reader().listing(1)).rejects.toThrow('Jotform answers showed no list of questions')
  })

  it('reads a question whole: its title, its asker, when they asked, and their words with their paragraphs, not the answers', async () => {
    const url = 'https://www.jotform.com/answers/43511761-can-jotform-workflows-handle-complete-maintenance-monitoring-automation'
    stubSite({ [url]: fixture('jotform-question.html') })
    const question = await reader().question({ externalId: '43511761', url })
    expect(question).toMatchObject({
      externalId: '43511761',
      url,
      title: 'Can Jotform Workflows Handle Complete Maintenance Monitoring Automation?',
      author: { handle: 'maple_ops', name: 'maple_ops' },
      profileUrl: null,
      postedAt: Date.parse('2026-11-23T09:08:01-05:00'),
    })
    expect(question?.text).toMatch(/^Dear Jotform Support Team,\n\nI would like to implement an automated WhatsApp notification system/)
    // A part split into its own thread sits in a nested element; it is still the asker's words.
    expect(question?.text).toContain('Can scheduled workflows check whether a particular form has been submitted or remains missing?')
    expect(question?.text).not.toContain('thanks for reaching out')
  })

  it('takes a question the site no longer shows as gone, and refuses a page with no question on it', async () => {
    stubSite({ 'https://www.jotform.com/answers/2-changed': '<html><body>Answers</body></html>' })
    expect(await reader().question({ externalId: '1', url: 'https://www.jotform.com/answers/1-gone' })).toBeNull()
    await expect(reader().question({ externalId: '2', url: 'https://www.jotform.com/answers/2-changed' })).rejects.toThrow(
      'Jotform answers showed no question at https://www.jotform.com/answers/2-changed'
    )
  })
})

describe('Typeform Community', () => {
  const reader = () => typeformReader(politeFetcher('Typeform Community', 0))

  it('lists the topics of the recent conversations once each, past the links to categories, members and replies', async () => {
    const asked = stubSite({ 'https://community.typeform.com/activity/recent': fixture('typeform-recent.html') })
    const listed = await reader().listing(1)
    expect(listed.map((topic) => topic.externalId)).toEqual(['18729', '18712', '18716', '18722', '18726', '2575'])
    expect(listed[2]?.url).toBe(
      'https://community.typeform.com/manage-your-typeform-account-48/charged-for-a-renewal-i-didn-t-want-and-i-can-t-reach-support-18716'
    )
    // Its robots.txt asks visitors not to sort, so only the page as it opens is read.
    expect(asked.map((ask) => ask.url)).toEqual(['https://community.typeform.com/activity/recent'])
    expect(reader().pages).toBe(1)
  })

  it('reads a question whole from its page: its title, its asker and their page, and their words with their line breaks', async () => {
    const url =
      'https://community.typeform.com/integrate-your-typeform-43/google-sheets-integration-fails-with-oops-something-went-wrong-all-troubleshooting-steps-already-tried-18649'
    stubSite({ [url]: fixture('typeform-topic.html') })
    const question = await reader().question({ externalId: '18649', url })
    expect(question).toMatchObject({
      externalId: '18649',
      title: 'Google Sheets integration fails with "Oops! Something went wrong" — all troubleshooting steps already tried',
      author: { handle: 'sheets_sam', name: 'sheets_sam' },
      profileUrl: 'https://community.typeform.com/members/sheets-sam-50001',
      postedAt: Date.parse('2026-10-28T14:29:39+00:00'),
    })
    expect(question?.text).toMatch(/^Hi everyone,\n\nI'm unable to connect the Google Sheets integration/)
    expect(question?.text).toContain('What happens:\n1. I click Connect')
    expect(question?.text).not.toContain('so sorry to hear that')
  })

  it('reads a conversation started without a question the same way: someone can be stuck in one', async () => {
    const url =
      'https://community.typeform.com/suggestions-feedback-34/over-4-000-phishing-reports-since-april-21-why-is-typeform-still-being-exploited-18665'
    stubSite({ [url]: fixture('typeform-conversation.html') })
    const conversation = await reader().question({ externalId: '18665', url })
    expect(conversation).toMatchObject({
      title: 'Over 4,000 phishing reports since April 21 — Why is Typeform still being exploited?',
      author: { handle: 'passport_watch', name: 'passport_watch' },
      profileUrl: 'https://community.typeform.com/members/passport-watch-50002',
      postedAt: Date.parse('2026-11-03T00:22:31+00:00'),
    })
    expect(conversation?.text).toMatch(/^Hello Typeform team and community,\n\nI want to bring attention/)
    expect(conversation?.text).not.toContain('looking into it')
  })

  it('passes over a topic that is no question or discussion, and refuses a page with nothing to read on it', async () => {
    stubSite({
      'https://community.typeform.com/updates-24/an-article-1':
        '<script type="application/ld+json">{"@type":"Article","headline":"News"}</script>',
      'https://community.typeform.com/updates-24/changed-2': '<html><body>Community</body></html>',
    })
    expect(await reader().question({ externalId: '1', url: 'https://community.typeform.com/updates-24/an-article-1' })).toBeNull()
    await expect(reader().question({ externalId: '2', url: 'https://community.typeform.com/updates-24/changed-2' })).rejects.toThrow(
      'Typeform Community showed nothing to read at'
    )
  })
})

describe('a post read as text', () => {
  it('reads white space the way a browser renders it, so a page’s indentation never reaches the words', () => {
    expect(postText('\n  <p>Hi everyone,</p>\n      <p>I am   stuck<br />\n  on this.</p>\n')).toBe('Hi everyone,\n\nI am stuck\non this.')
  })
})
