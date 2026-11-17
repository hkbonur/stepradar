import { describe, expect, it } from 'vitest'
import { waitingLine } from './waiting'

describe('waitingLine', () => {
  it('says nothing waits when every list is empty', () => {
    expect(waitingLine({ comments: 0, drafts: 0, found: 0, switchers: 0 })).toBe('Nothing waits on you.')
  })

  it('names only the lists with something in them, in the tabs order', () => {
    expect(waitingLine({ comments: 0, drafts: 10, found: 0, switchers: 1 })).toBe(
      '10 reply drafts and 1 person stuck with a competitor wait on you.'
    )
    expect(waitingLine({ comments: 2, drafts: 3, found: 2, switchers: 1 })).toBe(
      '2 comments, 3 reply drafts, 2 threads found on the web and 1 person stuck with a competitor wait on you.'
    )
  })

  it('takes the singular verb for exactly one thing', () => {
    expect(waitingLine({ comments: 1, drafts: 0, found: 0, switchers: 0 })).toBe('1 comment waits on you.')
    expect(waitingLine({ comments: 0, drafts: 0, found: 0, switchers: 2 })).toBe('2 people stuck with a competitor wait on you.')
  })
})
