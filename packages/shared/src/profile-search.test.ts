import { describe, expect, it } from 'vitest'
import {
  SEARCH_QUERIES_PER_SWEEP,
  linkedinSearchUrl,
  queriesOfSweep,
  profileSearchQueries,
  redditSearchUrl,
  xSearchUrl,
} from './profile-search'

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
      'https://x.com/search?q=%22Tally+alternative%22+since%3A2026-11-24&f=live&src=typed_query'
    )
  })

  it('asks LinkedIn for the latest posts of the past week', () => {
    expect(linkedinSearchUrl('"Tally alternative"')).toBe(
      'https://www.linkedin.com/search/results/content/?keywords=%22Tally+alternative%22&sortBy=%22date_posted%22&datePosted=%22past-week%22'
    )
  })
})
