import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { NO_SESSION_REFUSAL } from './core/model'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const NOW = Date.UTC(2026, 10, 27, 19, 36)
const MINUTE = 60_000
const HOUR = 60 * MINUTE

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

function insertRead(ctx: MutationCtx, account: Doc<'accounts'>, subreddit: string, at: number): Promise<Id<'requests'>> {
  return ctx.db.insert('requests', {
    accountId: account._id,
    ask: { kind: 'read_subreddit', subreddit, since: at - 3 * 24 * HOUR, limit: 10, known: [], rules: false },
    status: { kind: 'failed', at, error: 'kept only for its ask' },
    createdAt: at,
  })
}

/** A sweep's job that heard the extension's read and failed, at `at`, for want of a session or with `error`. */
function insertHeard(ctx: MutationCtx, account: Doc<'accounts'>, requestId: Id<'requests'>, at: number, error = NO_SESSION_REFUSAL) {
  return ctx.db.insert('jobs', {
    kind: 'listen',
    role: 'researcher',
    status: 'failed',
    accountId: account._id,
    attempts: 1,
    error,
    refused: true,
    requestId,
    createdAt: at,
    finishedAt: at + 8 * MINUTE,
  })
}

async function queuedHeard(t: ReturnType<typeof setup>): Promise<(Id<'requests'> | undefined)[]> {
  return t.run(async (ctx) =>
    (await ctx.db.query('jobs').collect()).filter((job) => job.status === 'queued' && job.kind === 'listen').map((job) => job.requestId)
  )
}

describe('a session back after it was away', () => {
  it("runs again the newest sweep's jobs that waited for it, hearing the reads the extension already made", async () => {
    const t = setup()
    const reads = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { handle: 'mellosty', platform: 'reddit' })
      await ctx.db.insert('session', { lastSeenAt: NOW - 2 * HOUR })
      const older = await insertRead(ctx, account, 'nocode', NOW - 2 * HOUR)
      await insertHeard(ctx, account, older, NOW - 2 * HOUR)
      const nocode = await insertRead(ctx, account, 'nocode', NOW - 20 * MINUTE)
      const n8n = await insertRead(ctx, account, 'n8n', NOW - 20 * MINUTE)
      await insertHeard(ctx, account, nocode, NOW - 20 * MINUTE)
      await insertHeard(ctx, account, n8n, NOW - 12 * MINUTE)
      return { nocode, n8n }
    })
    await t.mutation(api.private.model.claim, {})
    expect(new Set(await queuedHeard(t))).toEqual(new Set([reads.nocode, reads.n8n]))
    // Seen again a minute later, it was not away: nothing more is queued.
    vi.setSystemTime(NOW + MINUTE)
    await t.mutation(api.private.model.claim, {})
    expect(await queuedHeard(t)).toHaveLength(2)
  })

  it('runs nothing again while the session never left, or once a later run went through', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const listening = await insertAccount(ctx, { handle: 'mellosty', platform: 'reddit' })
      await ctx.db.insert('session', { lastSeenAt: NOW - MINUTE })
      await insertHeard(ctx, listening, await insertRead(ctx, listening, 'nocode', NOW - 20 * MINUTE), NOW - 20 * MINUTE)
    })
    await t.mutation(api.private.model.claim, {})
    expect(await queuedHeard(t)).toEqual([])

    const later = setup()
    await later.run(async (ctx) => {
      const account = await insertAccount(ctx, { handle: 'mellosty', platform: 'reddit' })
      await ctx.db.insert('session', { lastSeenAt: NOW - 2 * HOUR })
      await insertHeard(ctx, account, await insertRead(ctx, account, 'nocode', NOW - HOUR), NOW - HOUR)
      await ctx.db.insert('jobs', {
        kind: 'listen',
        role: 'researcher',
        status: 'done',
        accountId: account._id,
        attempts: 1,
        result: { read: 4, kept: 0, dropped: 4, stale: 0, switchers: 0, rulesUnread: [] },
        requestId: await insertRead(ctx, account, 'nocode', NOW - 10 * MINUTE),
        createdAt: NOW - 10 * MINUTE,
        finishedAt: NOW - 9 * MINUTE,
      })
    })
    await later.mutation(api.private.model.claim, {})
    expect(await queuedHeard(later)).toEqual([])
  })

  it('leaves a job that failed for its own reason, and one whose read is forgotten', async () => {
    const t = setup()
    const kept = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { handle: 'mellosty', platform: 'reddit' })
      await ctx.db.insert('session', { lastSeenAt: NOW - 2 * HOUR })
      const nocode = await insertRead(ctx, account, 'nocode', NOW - 15 * MINUTE)
      await insertHeard(ctx, account, nocode, NOW - 15 * MINUTE)
      await insertHeard(ctx, account, await insertRead(ctx, account, 'n8n', NOW - 14 * MINUTE), NOW - 14 * MINUTE, 'Reddit answered 500.')
      const forgotten = await insertRead(ctx, account, 'LawFirm', NOW - 13 * MINUTE)
      await insertHeard(ctx, account, forgotten, NOW - 13 * MINUTE)
      await ctx.db.delete(forgotten)
      return nocode
    })
    await t.mutation(api.private.model.claim, {})
    expect(await queuedHeard(t)).toEqual([kept])
  })
})
