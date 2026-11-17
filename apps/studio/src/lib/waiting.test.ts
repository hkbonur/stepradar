import { describe, expect, it } from 'vitest'
import { listenedLine, waitingLine } from './waiting'

describe('waitingLine', () => {
  it('says nothing waits when every list is empty', () => {
    expect(waitingLine({ comments: 0, drafts: 0, unread: 0, switchers: 0 })).toBe('Nothing waits on you.')
  })

  it('names only the lists with something in them, in the tabs order', () => {
    expect(waitingLine({ comments: 0, drafts: 10, unread: 0, switchers: 1 })).toBe(
      '10 reply drafts and 1 person stuck with a competitor wait on you.'
    )
    expect(waitingLine({ comments: 2, drafts: 3, unread: 2, switchers: 1 })).toBe(
      '2 comments, 3 reply drafts, 2 threads found on the web and 1 person stuck with a competitor wait on you.'
    )
  })

  it('takes the singular verb for exactly one thing', () => {
    expect(waitingLine({ comments: 1, drafts: 0, unread: 0, switchers: 0 })).toBe('1 comment waits on you.')
    expect(waitingLine({ comments: 0, drafts: 0, unread: 0, switchers: 2 })).toBe('2 people stuck with a competitor wait on you.')
  })
})

describe('listenedLine', () => {
  it('says what the listeners read and kept in the last day, so a quiet day is not silent', () => {
    expect(listenedLine({ kept: 0, dropped: 21, listening: true })).toBe(
      'In the last day the listeners read 21 new threads, kept none and dropped 21.'
    )
    expect(listenedLine({ kept: 1, dropped: 0, listening: true })).toBe(
      'In the last day the listeners read 1 new thread, kept 1 and dropped 0.'
    )
    expect(listenedLine({ kept: 0, dropped: 0, listening: true })).toBe('The listeners found no new thread in the last day.')
  })

  it('says nothing when no account listens', () => {
    expect(listenedLine({ kept: 0, dropped: 0, listening: false })).toBeNull()
  })
})
