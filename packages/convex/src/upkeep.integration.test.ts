import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { ACTION_LIMIT_MS } from './core/jobs'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const NOW = Date.UTC(2026, 9, 14, 12)
const MINUTE = 60_000

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

/** A listen job of the account's, running since `minutesAgo`, or queued then. */
function insertJob(ctx: MutationCtx, account: Doc<'accounts'>, status: 'running' | 'queued', minutesAgo: number): Promise<Id<'jobs'>> {
  const at = Date.now() - minutesAgo * MINUTE
  return ctx.db.insert('jobs', {
    kind: 'listen',
    role: 'researcher',
    status,
    accountId: account._id,
    attempts: status === 'running' ? 1 : 0,
    createdAt: at,
    ...(status === 'running' ? { startedAt: at } : {}),
  })
}

describe('a job its action outlived', () => {
  it('fails a job left running past the action limit, saying so, and leaves one still within it', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    const stuck = await t.run((ctx) => insertJob(ctx, account, 'running', 30))
    const working = await t.run((ctx) => insertJob(ctx, account, 'running', ACTION_LIMIT_MS / MINUTE - 1))
    const queued = await t.run((ctx) => insertJob(ctx, account, 'queued', 30))

    await t.mutation(internal.internal.upkeep.failStuckJobs, {})

    const status = async (id: Id<'jobs'>) => (await t.run((ctx) => ctx.db.get(id)))?.status
    expect(await t.run((ctx) => ctx.db.get(stuck))).toMatchObject({
      status: 'failed',
      refused: true,
      error: expect.stringContaining('10 minutes'),
      finishedAt: expect.any(Number),
    })
    expect(await status(working)).toBe('running')
    expect(await status(queued)).toBe('queued')
  })

  it('shows the job it failed as a blocker, with what to do', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    const jobId = await t.run((ctx) => insertJob(ctx, account, 'running', 30))
    await t.mutation(internal.internal.upkeep.failStuckJobs, {})
    const [blocker] = (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
    expect(blocker).toMatchObject({ kind: 'job', jobId, text: expect.stringContaining('the next run tries again') })
  })
})
