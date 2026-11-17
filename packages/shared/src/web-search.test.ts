import { describe, expect, it } from 'vitest'
import { customerPlaceOf, finderQueries, postedAtOf, queriesOfDay, webQueries, webSiteOf } from './web-search'

const PROFILE = { competitors: ['Typeform', 'Tally'], searchTerms: ['collect client documents'] }

describe('the web search', () => {
  it("asks the sponsor's name, each competitor as someone choosing or leaving it, and each search term", () => {
    expect(webQueries('Formstep', PROFILE).map((query) => query.q)).toEqual([
      '"Formstep"',
      '"Typeform" alternative',
      '"Typeform" vs',
      'switch from "Typeform"',
      '"Tally" alternative',
      '"Tally" vs',
      'switch from "Tally"',
      '"collect client documents"',
    ])
    expect(webQueries('Formstep', PROFILE)[4]?.name).toBe('Tally')
  })

  it('asks a few queries a day, in turn, so every one is asked within a few days', () => {
    const queries = webQueries('Formstep', PROFILE)
    const asked = [0, 1, 2].flatMap((day) => queriesOfDay(queries, day, 3).map((query) => query.q))
    expect(new Set(asked)).toEqual(new Set(queries.map((query) => query.q)))
    expect(queriesOfDay(queries.slice(0, 2), 5, 3)).toHaveLength(2)
  })

  it("keeps to Reddit or a forum's host, and does not look on Hacker News, X or LinkedIn", () => {
    expect(webSiteOf({ platform: 'reddit' })).toBe('reddit.com')
    expect(
      webSiteOf({ platform: 'forum', forum: { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' } })
    ).toBe('community.n8n.io')
    expect(webSiteOf({ platform: 'hackernews' })).toBeNull()
    expect(webSiteOf({ platform: 'x' })).toBeNull()
  })

  it('reads when a result was posted from what the engine writes, and nothing it does not read', () => {
    const now = Date.UTC(2026, 10, 17, 12)
    expect(postedAtOf('3 days ago', now)).toBe(now - 3 * 86_400_000)
    expect(postedAtOf('1 hour ago', now)).toBe(now - 3_600_000)
    expect(postedAtOf('Mar 10, 2022', now)).toBe(Date.parse('Mar 10, 2022'))
    expect(postedAtOf('sometime', now)).toBeNull()
    expect(postedAtOf(null, now)).toBeNull()
  })
})

describe('the community finder', () => {
  it('asks the sponsor, where people choose a tool, and what they call the job, at most ten', () => {
    expect(finderQueries('Formstep', PROFILE).map((query) => query.q)).toEqual([
      '"Formstep"',
      '"Typeform" alternative',
      '"Tally" alternative',
      '"collect client documents"',
    ])
  })

  it('places a Reddit thread in its subreddit and a forum thread on its host, and no article anywhere', () => {
    expect(customerPlaceOf('https://www.reddit.com/r/smallbusiness/comments/abc/forms/')).toEqual({
      kind: 'subreddit',
      name: 'smallbusiness',
    })
    expect(customerPlaceOf('https://community.make.com/t/typeform-alternative/12345')).toEqual({
      kind: 'forum',
      host: 'community.make.com',
    })
    expect(customerPlaceOf('https://www.reddit.com/r/smallbusiness/')).toBeNull()
    expect(customerPlaceOf('https://zapier.com/blog/best-form-builder')).toBeNull()
    expect(customerPlaceOf('not a link')).toBeNull()
  })
})
