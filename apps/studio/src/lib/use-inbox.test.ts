import type { Id } from '@stepradar/convex/_generated/dataModel'
import { describe, expect, it } from 'vitest'
import { waitingFor, type Inbox } from './use-inbox'

// The ids are opaque strings to the count: these stand in for two accounts and a job.
const ADA = 'ada' as Id<'accounts'>
const MAX = 'max' as Id<'accounts'>
const JOB = 'job' as Id<'jobs'>

const BLOCKERS: Inbox['blockers'] = [
  { kind: 'session', title: 'Claude Code is not listening', text: '', command: '/stepradar:listen' },
  { kind: 'subreddits', title: 'u/ada listens in no subreddit yet', text: '', accountId: ADA },
  { kind: 'job', title: 'Match failed for u/max', text: '', jobId: JOB, accountId: MAX },
  { kind: 'community', title: 'Reading Jotform answers failed', text: '', site: 'jotform_answers' },
]

describe('what waits for an account', () => {
  it('counts its items and the blockers that name it, not the ones about everything', () => {
    // The last is a switcher found in a competitor community, with no account.
    const items = [{ account: { _id: ADA } }, { account: { _id: MAX } }, { account: { _id: ADA } }, { account: null }]
    expect(waitingFor({ items, blockers: BLOCKERS }, ADA)).toBe(3)
    expect(waitingFor({ items, blockers: BLOCKERS }, MAX)).toBe(2)
  })
})
