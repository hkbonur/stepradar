import { describe, expect, it } from 'vitest'
import type { Doc, Id } from '../_generated/dataModel'
import { nextSteps, type NextStepsInput } from './steps'

const HOUR = 3_600_000
const NOW = Date.UTC(2026, 9, 14, 12)

const ADA = { _id: 'a1' as Id<'accounts'>, platform: 'reddit', handle: 'ada' } as Doc<'accounts'>

const reply = (id: string, title: string | null) =>
  ({
    _id: id as Id<'replies'>,
    posted: { kind: 'linked', at: 0, url: `https://www.reddit.com/r/n8n/comments/${id}/`, externalId: `t1_${id}` },
    thread: { title, url: 'https://www.reddit.com/r/n8n/' },
  }) as Doc<'replies'>

const NONE: NextStepsInput = {
  comments: [],
  firstDrafts: [],
  takingOff: [],
  drafts: [],
  leaks: [],
}

describe('the next steps', () => {
  it('ranks comments first, then a thread taking off and a draft about to go stale', () => {
    const steps = nextSteps(
      {
        comments: [{ account: ADA, waiting: 2 }],
        firstDrafts: [],
        takingOff: [{ account: ADA, reply: reply('r1', 'Webhook retries'), reach: 640, grew: 420 }],
        drafts: [{ account: ADA, reply: reply('r2', null), staleAt: NOW + 2 * HOUR }],
        leaks: [],
      },
      NOW
    )
    expect(steps.map((step) => [step.kind, step.text, step.url])).toEqual([
      ['comments', 'Answer 2 comments for u/ada: the drafts wait under each.', '/'],
      [
        'taking_off',
        'Your reply on Webhook retries is taking off: 640 reach, up 420 since the read before. Answer what comes in.',
        'https://www.reddit.com/r/n8n/comments/r1/',
      ],
      ['draft', 'A draft for u/ada goes stale in 2 hours: post it or let it go.', '/accounts/a1/replies'],
    ])
  })

  it('says nothing of a draft with time left', () => {
    expect(nextSteps({ ...NONE, drafts: [{ account: ADA, reply: reply('r2', null), staleAt: NOW + 20 * HOUR }] }, NOW)).toEqual([])
  })

  it("asks for a new account's first post after the comments, on the replies page for a reply and on the post's page for a post", () => {
    const MAX = { _id: 'a2' as Id<'accounts'>, platform: 'x', handle: 'max' } as Doc<'accounts'>
    const steps = nextSteps(
      {
        ...NONE,
        comments: [{ account: ADA, waiting: 1 }],
        firstDrafts: [
          { account: ADA, draft: { kind: 'reply' } },
          { account: MAX, draft: { kind: 'post', postId: 'p1' as Id<'posts'> } },
        ],
      },
      NOW
    )
    expect(steps.map((step) => [step.kind, step.text, step.url])).toEqual([
      ['comments', 'Answer 1 comment for u/ada: the drafts wait under each.', '/'],
      ['first_post', "No draft of u/ada's has gone out yet: post one on Reddit yourself, then mark it posted.", '/accounts/a1/replies'],
      ['first_post', "No draft of @max's has gone out yet: post one on X yourself, then mark it posted.", '/posts/p1'],
    ])
  })

  it('says where each leak is, and where to look', () => {
    const MAX = { _id: 'a2' as Id<'accounts'>, platform: 'x', handle: 'max' } as Doc<'accounts'>
    const steps = nextSteps(
      {
        ...NONE,
        leaks: [
          { account: MAX, leak: { rate: 0.004, before: 0.012, mock: false } },
          { account: ADA, leak: { rate: 0, before: null, mock: true } },
        ],
      },
      NOW
    )
    expect(steps.map((step) => [step.kind, step.text, step.url])).toEqual([
      [
        'leak',
        '0.40% of the people the linked posts of @max reached in 28 days clicked through against 1.20% in the 28 days before. Look at how its posts open and end: that is what moves who clicks.',
        '/reports/a2',
      ],
      [
        'leak',
        'None of the people the linked posts of u/ada reached in 28 days clicked through. Look at how its posts open and end: that is what moves who clicks. Mock numbers.',
        '/reports/a1',
      ],
    ])
  })
})
