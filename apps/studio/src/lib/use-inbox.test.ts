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
]

describe('what waits for an account', () => {
  it('counts its items and the blockers that name it, not the ones about everything', () => {
    const items = [{ account: { _id: ADA } }, { account: { _id: MAX } }, { account: { _id: ADA } }]
    expect(waitingFor({ items, blockers: BLOCKERS }, ADA)).toBe(3)
    expect(waitingFor({ items, blockers: BLOCKERS }, MAX)).toBe(2)
  })
})
