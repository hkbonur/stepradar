import { describe, expect, it } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

describe('the strategy loop', () => {
  it('reviews the strategy when the operator asks, through the job queue, one review at a time', async () => {
    const t = setup()
    const accountId: Id<'accounts'> = await t.run(async (ctx) => (await insertAccount(ctx))._id)

    const jobId = await t.mutation(api.private.strategy.reviewNow, { accountId })
    await expect(t.mutation(api.private.strategy.reviewNow, { accountId })).rejects.toThrow(
      'Ada Automates is already reviewing the strategy.'
    )
    await t.finishAllScheduledFunctions(() => {})
    const job = await t.run((ctx) => ctx.db.get(jobId))
    expect(job?.status).toBe('done')
    // Nothing measured yet, so nothing moves: the review leaves its stamp and its goal note.
    expect(job?.result).toEqual({ changes: 0, goalNoteId: expect.any(String) })
    const account = await t.run((ctx) => ctx.db.get(accountId))
    expect(account?.strategy).toEqual({ pillarWeights: [], reviewedAt: expect.any(Number) })
  })

  it('reviews every active account from the weekly cron', async () => {
    const t = setup()
    const [active, paused] = await t.run(async (ctx) => {
      const first = await insertAccount(ctx)
      const second = await insertAccount(ctx, { name: 'Max Ships', handle: 'max.ships' })
      await ctx.db.patch(second._id, { paused: true })
      return [first._id, second._id]
    })
    await t.mutation(internal.internal.schedule.reviewStrategies, {})
    await t.finishAllScheduledFunctions(() => {})
    // A query result cannot carry undefined, so the test asks whether each account was reviewed.
    const reviewed = await t.run(async (ctx) =>
      Promise.all([active, paused].map(async (id) => (await ctx.db.get(id))?.strategy?.reviewedAt !== undefined))
    )
    expect(reviewed).toEqual([true, false])
  })
})

describe('the seeded strategy', () => {
  it('gives Ada a reviewed strategy with its goal note, and Max none', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    const seeded = await t.run(async (ctx) => {
      const accounts = await ctx.db.query('accounts').collect()
      const ada = accounts.find((account) => account.handle === 'ada_automates' && account.platform === 'x')
      const max = accounts.find((account) => account.handle === 'max_builds')
      if (!ada || !max) throw new Error('the seed has no Ada and Max')
      const active = async (accountId: Id<'accounts'>) =>
        ctx.db
          .query('memories')
          .withIndex('by_account_status', (q) => q.eq('accountId', accountId).eq('status', 'active'))
          .collect()
      const adaMemories = await active(ada._id)
      return {
        ada,
        max,
        learnings: adaMemories
          .filter((memory) => memory.kind === 'learning')
          .map((memory) => memory.text)
          .sort(),
        // Beside the learnings: the review's goal note, the operator's fact and rule, and the morning's
        // research (a brief and the one repeated question).
        others: adaMemories
          .filter((memory) => memory.kind !== 'learning')
          .map((memory) => memory.kind)
          .sort(),
        maxMemories: (await active(max._id)).length,
      }
    })
    expect(seeded.ada.strategy?.reviewedAt).toEqual(expect.any(Number))
    expect(seeded.learnings.every((text) => /^Over the last 28 days .* So ".*" gets \d+% of the evergreen plan/.test(text))).toBe(true)
    expect(seeded.others).toEqual(['brief', 'fact', 'goal_note', 'problem', 'rule', 'rule'])
    expect(seeded.max.strategy).toBeUndefined()
    expect(seeded.maxMemories).toBe(0)
  })
})
