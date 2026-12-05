import { readFileSync } from 'node:fs'
import type { Forum } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import { robotsAllow } from '../robots'
import { insidedForumAt, insidedReader } from './insided'

/** A page saved from community.zapier.com on 2026-11-25, trimmed to its widget's JSON, its members renamed (fixtures/). */
function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
}

const ZAPIER: Forum = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'insided' }

/** community.zapier.com's robots.txt as read on 2026-11-25. */
const ROBOTS = `Sitemap: https://community.zapier.com/sitemap.xml
Content-Signal: ai-train=no, search=yes, ai-input=yes

User-agent: *
Disallow: /members/
Disallow: ?userid=
Disallow: sort=
Disallow: search_type=tag
Disallow: search?q=
Disallow: postid=

User-agent: GPTBot
User-agent: ClaudeBot
Disallow: /members/
`

const PAGES: Record<string, string> = {
  'https://community.zapier.com/robots.txt': ROBOTS,
  'https://community.zapier.com/activity/recent': fixture('insided-recent.html'),
  'https://community.zapier.com/topic/show?tid=54071': fixture('insided-topic.html'),
  'https://community.zapier.com/getting-started-112/community-code-of-conduct-11488': fixture('insided-conduct.html'),
}

/** The forum's pages by address, any other gone; returns the addresses asked, in order. */
function site(pages: Record<string, string> = PAGES) {
  const asked: string[] = []
  const fetchPage = async (url: string) => {
    asked.push(url)
    return pages[url] ?? null
  }
  return { asked, fetchPage }
}

const SINCE = Date.parse('2026-11-22T00:00:00Z')
const QUERY = { terms: [], since: SINCE, limit: 10, communities: null, sponsorName: 'Formstep', niche: 'Zapier for small teams' }

describe('robotsAllow', () => {
  it('disallows what robots.txt disallows for every visitor, a rule with no slash wherever a path holds it', () => {
    const allowed = robotsAllow(ROBOTS)
    expect(allowed('/activity/recent')).toBe(true)
    expect(allowed('/activity/recent?page=2')).toBe(true)
    expect(allowed('/topic/show?tid=54071')).toBe(true)
    for (const path of ['/members/ada-1', '/activity/recent?sort=lastActivityAt&page=2', '/search?q=tally', '/a-1/b-2?postid=9'])
      expect(allowed(path)).toBe(false)
    expect(robotsAllow('User-agent: *\nDisallow: /private*.json$')('/private/a.json')).toBe(false)
    expect(robotsAllow('User-agent: GPTBot\nDisallow: /')('/activity/recent')).toBe(true)
  })
})

describe('the inSided reader', () => {
  it('finds an inSided forum by its listing, named as its titles name it', async () => {
    const { fetchPage } = site()
    expect(await insidedForumAt('https://community.zapier.com', fetchPage)).toEqual(ZAPIER)
    expect(await insidedForumAt('https://example.com', fetchPage)).toBeNull()
  })

  it('reads the topics started since the query’s time someone asks in, not an article, a pinned note or one with a best answer', async () => {
    const { asked, fetchPage } = site()
    const found = await insidedReader(ZAPIER, fetchPage).search?.(QUERY)
    expect(found?.map((thread) => thread.externalId)).toEqual(['54132', '54131'])
    expect(found?.[1]).toMatchObject({
      url: 'https://community.zapier.com/troubleshooting-99/error-in-publishing-zap-54131',
      title: 'Error in publishing Zap',
      text: expect.stringContaining('i got a message that i should confirm my email'),
      author: { handle: 'member2', name: 'member2' },
      reach: 0,
      community: 'Troubleshooting',
      topics: [],
    })
    // One page of recent activity: its last topic was active before the query's time.
    expect(asked).toEqual(['https://community.zapier.com/robots.txt', 'https://community.zapier.com/activity/recent'])
  })

  it('keeps to the communities asked, skips what the account read before, and never searches by words', async () => {
    const reader = insidedReader(ZAPIER, site().fetchPage)
    expect(await reader.search?.({ ...QUERY, communities: ['How Do I'] })).toEqual([])
    expect((await reader.search?.({ ...QUERY, known: new Set(['54132']) }))?.map((thread) => thread.externalId)).toEqual(['54131'])
    const { asked, fetchPage } = site()
    expect(await insidedReader(ZAPIER, fetchPage).search?.({ ...QUERY, terms: ['Tally'], named: true })).toEqual([])
    expect(asked).toEqual([])
  })

  it('reads a topic’s replies as its discussion, the best answer accepted, and none of a topic gone', async () => {
    const reader = insidedReader(ZAPIER, site().fetchPage)
    const discussion = await reader.discussion?.('54071')
    expect(discussion?.map((post) => [post.author, post.accepted])).toEqual([
      ['member6', false],
      ['member7', true],
      ['member8', false],
    ])
    expect(discussion?.[0]?.text).toContain('missing a whole block of Charge fields')
    // A reply's discussion holds the topic's own post and the other replies.
    const aroundReply = await reader.discussion?.('54071/206782')
    expect(aroundReply?.map((post) => post.author)).toEqual(['member8', 'member7', 'member8'])
    expect(await reader.discussion?.('99999')).toBeNull()
  })

  it('reads the community’s code of conduct as every category’s rules, or says none were read', async () => {
    const rules = await insidedReader(ZAPIER, site().fetchPage).rules?.('Troubleshooting')
    expect(rules).toContain('The Zapier Community is a global community')
    const withoutLink = {
      ...PAGES,
      'https://community.zapier.com/activity/recent': fixture('insided-recent.html').replace(/code-of-conduct/g, 'welcome'),
    }
    expect(await insidedReader(ZAPIER, site(withoutLink).fetchPage).rules?.('Troubleshooting')).toBe(
      'Zapier Community links a visitor to no community guidelines, so none were read.'
    )
  })

  it('refuses a page robots.txt disallows rather than reading it', async () => {
    const strict = { ...PAGES, 'https://community.zapier.com/robots.txt': 'User-agent: *\nDisallow: /activity/' }
    await expect(insidedReader(ZAPIER, site(strict).fetchPage).search?.(QUERY)).rejects.toThrow(
      'Zapier Community asks visitors not to read /activity/recent, so Stepradar does not.'
    )
  })
})
