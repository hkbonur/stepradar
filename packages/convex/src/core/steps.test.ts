import { describe, expect, it } from 'vitest'
import type { Doc, Id } from '../_generated/dataModel'
import { nextSteps } from './steps'

const HOUR = 3_600_000
const NOW = Date.UTC(2026, 9, 14, 12)

const ADA = { _id: 'a1' as Id<'accounts'>, platform: 'reddit', handle: 'ada' } as Doc<'accounts'>

const reply = (id: string) => ({ _id: id as Id<'replies'> }) as Doc<'replies'>

describe('the next steps', () => {
  it('ranks comments first, then a draft about to go stale', () => {
    const steps = nextSteps(
      { comments: [{ account: ADA, waiting: 2 }], drafts: [{ account: ADA, reply: reply('r2'), staleAt: NOW + 2 * HOUR }] },
      NOW
    )
    expect(steps.map((step) => [step.kind, step.text, step.url])).toEqual([
      ['comments', 'Answer 2 comments for u/ada: the drafts wait under each.', '/'],
      ['draft', 'A draft for u/ada goes stale in 2 hours: post it or let it go.', '/accounts/a1/replies'],
    ])
  })

  it('says nothing of a draft with time left', () => {
    expect(nextSteps({ comments: [], drafts: [{ account: ADA, reply: reply('r2'), staleAt: NOW + 20 * HOUR }] }, NOW)).toEqual([])
  })
})
