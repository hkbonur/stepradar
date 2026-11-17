import { describe, expect, it } from 'vitest'
import { askedTerms, rankFound, searchTermGroups } from './found'
import type { FoundThread } from './types'

function found(externalId: string, reach: number, topics: string[]): FoundThread {
  return {
    externalId,
    url: `https://reddit.com/${externalId}`,
    title: externalId,
    text: '',
    postedAt: 0,
    author: { handle: 'dana', name: 'dana' },
    reach,
    community: 'n8n',
    comments: 0,
    topics,
  }
}

describe('rankFound', () => {
  it('keeps an item two terms found once, with both terms, and no more than the limit', () => {
    const all = [found('a', 10, ['n8n']), { ...found('b', 30, ['n8n']), postedAt: 1 }, found('a', 10, ['webhooks']), found('c', 5, ['n8n'])]
    expect(rankFound(all, { limit: 2 })).toEqual([{ ...found('b', 30, ['n8n']), postedAt: 1 }, found('a', 10, ['n8n', 'webhooks'])])
  })

  it('keeps the newest first, whatever they moved: a quiet asker is as likely a customer (ADR 0007)', () => {
    const quiet = { ...found('new', 0, ['n8n']), postedAt: 2 }
    const busy = { ...found('busy', 90, ['n8n']), postedAt: 1 }
    expect(rankFound([busy, quiet], { limit: 1 })).toEqual([quiet])
  })
})

describe('askedTerms', () => {
  it('asks for what is new with no term, and for the profile apart, where it names anything', () => {
    expect(askedTerms(['Typeform'])).toEqual([{ terms: [] }, { terms: ['Typeform'], named: true }])
    expect(askedTerms([])).toEqual([{ terms: [] }])
  })
})

describe('searchTermGroups', () => {
  it('asks a query for each group and keeps every thread in the order found, what is new first, one both found once', async () => {
    const asked: string[][] = []
    const search = async ({ terms }: { terms: string[] }) => {
      asked.push(terms)
      return terms.length === 0 ? [found('a', 10, [])] : [found('a', 10, ['Typeform']), found('b', 30, ['Typeform'])]
    }
    expect(await searchTermGroups(['Typeform'], search)).toEqual([found('a', 10, ['Typeform']), found('b', 30, ['Typeform'])])
    expect(asked).toEqual([[], ['Typeform']])
  })
})
