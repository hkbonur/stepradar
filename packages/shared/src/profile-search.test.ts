import { describe, expect, it } from 'vitest'
import {
  ACCOUNT_SEARCH_LIMITS,
  SEARCHES_PROPOSED,
  SEARCH_QUERIES_PER_SWEEP,
  accountSearchQueries,
  fitProposedSearches,
  linkedinSearchUrl,
  searchesProblem,
  tidySearches,
  queriesOfSweep,
  profileSearchQueries,
  redditSearchUrl,
  xSearchUrl,
} from './profile-search'
import { SPONSOR_PROFILE_LIMITS } from './workspace'

const PROFILE = { competitors: ['Jotform', 'Content Snare'], searchTerms: ['client portal', 'intake'] }

describe('profileSearchQueries', () => {
  it('asks the sponsor’s name, each competitor as someone leaving it as one quoted phrase, then each term, phrases in quotes', () => {
    expect(profileSearchQueries('Formstep', PROFILE).map((query) => query.q)).toEqual([
      'Formstep',
      '"Jotform alternative"',
      '"alternative to Jotform"',
      '"Jotform vs"',
      '"switch from Jotform"',
      '"Content Snare alternative"',
      '"alternative to Content Snare"',
      '"Content Snare vs"',
      '"switch from Content Snare"',
      '"client portal"',
      'intake',
    ])
    expect(profileSearchQueries('Formstep', PROFILE)[5]).toEqual({ q: '"Content Snare alternative"', name: 'Content Snare' })
  })
})

describe('accountSearchQueries', () => {
  it('asks the product profile’s queries while the account keeps no searches of its own', () => {
    expect(accountSearchQueries('Formstep', PROFILE, undefined)).toEqual(profileSearchQueries('Formstep', PROFILE))
  })

  it('asks the sponsor’s name, then the account’s own searches as written, each with the competitor or term it names', () => {
    const own = [
      '"European alternative to jotform" -filter:links',
      '"client portal" AND recommend',
      '"what do you use" intake',
      'chasing receipts',
    ]
    expect(accountSearchQueries('Formstep', PROFILE, own)).toEqual([
      { q: 'Formstep', name: 'Formstep' },
      { q: own[0], name: 'Jotform' },
      { q: own[1], name: 'client portal' },
      { q: own[2], name: 'intake' },
      { q: own[3], name: null },
    ])
  })

  it('asks the sponsor’s name once, and only it when the account keeps no searches', () => {
    expect(accountSearchQueries('Formstep', PROFILE, ['formstep', 'intake'])).toEqual([
      { q: 'Formstep', name: 'Formstep' },
      { q: 'intake', name: 'intake' },
    ])
    expect(accountSearchQueries('Formstep', PROFILE, [])).toEqual([{ q: 'Formstep', name: 'Formstep' }])
  })

  it('names nothing for a search that asks for several competitors, and never one it leaves out', () => {
    const queries = accountSearchQueries('Formstep', PROFILE, [
      '"European alternative" AND (Jotform OR "Content Snare")',
      '"alternative to Jotform" NOT "Content Snare" -intake',
      '"client portal" OR intake',
    ])
    expect(queries.map((query) => query.name)).toEqual(['Formstep', null, 'Jotform', null])
  })

  it('names a competitor only where it stands as a word, not inside another', () => {
    expect(accountSearchQueries('Formstep', { competitors: ['Tally'], searchTerms: [] }, ['tallying votes'])[1]).toEqual({
      q: 'tallying votes',
      name: null,
    })
  })
})

describe('tidySearches and searchesProblem', () => {
  it('keeps each search trimmed and once, in any case, and drops the empty ones', () => {
    expect(tidySearches(['  "client   portal" ', '', '"Client Portal"', 'intake'])).toEqual(['"client portal"', 'intake'])
  })

  it('refuses more searches than an account keeps, or one past its length', () => {
    expect(searchesProblem(['intake'])).toBeNull()
    const many = Array.from({ length: ACCOUNT_SEARCH_LIMITS.count + 1 }, (_, index) => `search ${index}`)
    expect(searchesProblem(many)).toBe(`Keep to ${ACCOUNT_SEARCH_LIMITS.count} searches.`)
    expect(searchesProblem(['a'.repeat(ACCOUNT_SEARCH_LIMITS.length + 1)])).toMatch(/^Keep each search to 200 characters/)
  })

  it('keeps every query a full product profile makes, so they save unchanged as the account’s own', () => {
    const full = {
      competitors: Array.from({ length: SPONSOR_PROFILE_LIMITS.competitors.count }, (_, index) => `Rival ${index}`),
      searchTerms: Array.from({ length: SPONSOR_PROFILE_LIMITS.searchTerms.count }, (_, index) => `term ${index}`),
    }
    const written = profileSearchQueries('Formstep', full)
      .slice(1)
      .map((query) => query.q)
    expect(searchesProblem(written)).toBeNull()
  })

  it('fits a proposal: the sponsor’s name alone out, one too long out, cut to the count', () => {
    const proposed = [
      'Formstep',
      '"Formstep"',
      'a'.repeat(ACCOUNT_SEARCH_LIMITS.length + 1),
      ...Array.from({ length: 20 }, (_, i) => `q${i}`),
    ]
    const fit = fitProposedSearches(proposed, 'Formstep')
    expect(fit).toHaveLength(SEARCHES_PROPOSED)
    expect(fit[0]).toBe('q0')
  })
})

describe('queriesOfSweep', () => {
  it('asks a few queries a sweep, in turn, so every one is asked within a few sweeps', () => {
    const queries = profileSearchQueries('Formstep', PROFILE)
    const asked = [0, 1, 2].map((hour) =>
      queriesOfSweep(queries, Date.UTC(2026, 10, 24) + hour * 3_600_000 + 1_234).map((query) => query.q)
    )
    expect(asked.every((sweep) => sweep.length === SEARCH_QUERIES_PER_SWEEP)).toBe(true)
    expect(new Set(asked.flat())).toEqual(new Set(queries.map((query) => query.q)))
    // The next hour's sweep starts where the last one stopped.
    const first = queries.findIndex((query) => query.q === asked[0]?.[0])
    expect(asked[1]?.[0]).toBe(queries[(first + SEARCH_QUERIES_PER_SWEEP) % queries.length]?.q)
  })

  it('asks every query each sweep when the profile makes only a few', () => {
    expect(queriesOfSweep(profileSearchQueries('Formstep', { competitors: [], searchTerms: ['intake'] }), Date.now())).toHaveLength(2)
  })
})

describe('redditSearchUrl', () => {
  it('searches all of old.reddit, newest first', () => {
    expect(redditSearchUrl('"switch from Jotform"')).toBe('https://old.reddit.com/search?q=%22switch+from+Jotform%22&sort=new&t=week')
  })
})

describe('X’s and LinkedIn’s search', () => {
  it('asks X for the latest posts from the day the sweep looks back to', () => {
    expect(xSearchUrl('"Tally alternative"', Date.UTC(2026, 10, 24, 9, 30))).toBe(
      'https://x.com/search?q=%28%22Tally+alternative%22%29+since%3A2026-11-24&f=live&src=typed_query'
    )
  })

  it('asks LinkedIn for the latest posts of the past week', () => {
    expect(linkedinSearchUrl('"Tally alternative"')).toBe(
      'https://www.linkedin.com/search/results/content/?keywords=%22Tally+alternative%22&sortBy=%22date_posted%22&datePosted=%22past-week%22'
    )
  })
})
