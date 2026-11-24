import { describe, expect, it } from 'vitest'
import { foundPosted, postedItemOf, saidPosted, wentOutAt } from './posted'

const ITEM = {
  externalId: '296315/4',
  parts: ['Use an idempotency key.'],
  postedAt: 1_000,
  parentId: '296315',
  url: 'https://community.n8n.io/t/webhook-retries/296315/4',
  community: 'Questions',
}

describe('posted', () => {
  it('records how a draft went out: said with no link, linked, or found by the match', () => {
    expect(saidPosted(5, null)).toEqual({ kind: 'said', at: 5 })
    const url = 'https://www.reddit.com/r/n8n/comments/abc123/retries/def456/'
    expect(saidPosted(5, { url, externalId: 't1_def456' })).toEqual({ kind: 'linked', at: 5, url, externalId: 't1_def456' })
    // The match takes the platform's time, id and link.
    expect(foundPosted(ITEM)).toEqual({ kind: 'found', at: 1_000, externalId: '296315/4', url: ITEM.url })
    expect(foundPosted({ ...ITEM, url: null })).toEqual({ kind: 'found', at: 1_000, externalId: '296315/4' })
  })

  it('names the item that went out, none before or without a link, and when', () => {
    expect(postedItemOf(undefined)).toBeNull()
    expect(postedItemOf({ kind: 'said', at: 5 })).toBeNull()
    expect(postedItemOf(foundPosted(ITEM))).toEqual({ kind: 'found', at: 1_000, externalId: '296315/4', url: ITEM.url })
    expect(wentOutAt({ _id: 'p1', posted: { kind: 'said', at: 5 } })).toBe(5)
    expect(() => wentOutAt({ _id: 'p1' })).toThrow('p1 went out, but says nothing of when')
  })
})
