import { describe, expect, it } from 'vitest'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { insertMeasuredPost, insertAccount } from '../../test/fixtures'
import { setup } from '../../test/setup'
import { goalNoteText, reviewStrategy } from './strategy'

const DAY = 24 * 60 * 60 * 1000

async function reload(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<Doc<'accounts'>> {
  const account = await ctx.db.get(accountId)
  if (!account) throw new Error('account vanished')
  return account
}

async function journalOf(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<Doc<'journal'>[]> {
  return ctx.db
    .query('journal')
    .withIndex('by_account_time', (q) => q.eq('accountId', accountId))
    .collect()
}

async function memoriesOf(ctx: MutationCtx, accountId: Id<'accounts'>, kind: Doc<'memories'>['kind']): Promise<Doc<'memories'>[]> {
  const rows = await ctx.db
    .query('memories')
    .withIndex('by_account_kind_status', (q) => q.eq('accountId', accountId).eq('kind', kind))
    .collect()
  return rows.sort((a, b) => a.createdAt - b.createdAt)
}

async function messagesOf(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<string[]> {
  const messages = await ctx.db
    .query('messages')
    .withIndex('by_account', (q) => q.eq('accountId', accountId))
    .collect()
  return messages.map((message) => message.text)
}

describe('reviewStrategy', () => {
  it('moves pillar weight to the pillar whose readers clicked through more, and says why', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const inserted = await insertAccount(ctx)
      await ctx.db.patch(inserted._id, { pillars: ['n8n tutorials', 'Automation fails'] })
      const account = await reload(ctx, inserted._id)
      const now = Date.now()
      for (const daysAgo of [5, 7]) {
        await insertMeasuredPost(ctx, account, { postedAt: now - daysAgo * DAY, impressions: 1000, clicks: 30, pillar: 'Automation fails' })
        await insertMeasuredPost(ctx, account, { postedAt: now - daysAgo * DAY, impressions: 1000, clicks: 10, pillar: 'n8n tutorials' })
      }
      // Out of the 28 days: it would put "n8n tutorials" ahead if it counted.
      await insertMeasuredPost(ctx, account, { postedAt: now - 40 * DAY, impressions: 1000, clicks: 900, pillar: 'n8n tutorials' })

      const outcome = await reviewStrategy(ctx, account, now)

      expect(outcome).toEqual({ changes: 1, goalNoteId: expect.any(String) })
      const after = await reload(ctx, account._id)
      expect(after.strategy?.pillarWeights).toEqual([
        { pillar: 'n8n tutorials', weight: expect.closeTo(0.4) },
        { pillar: 'Automation fails', weight: expect.closeTo(0.6) },
      ])
      expect(after.strategy?.reviewedAt).toBe(now)
      const entry = (await journalOf(ctx, account._id)).find((candidate) => candidate.kind === 'pillar_weights')
      expect(entry).toMatchObject({
        actor: 'analyst',
        text: '"Automation fails" gets 60% of the evergreen plan, up from 50%, and "n8n tutorials" 40%, down from 50%.',
        reason:
          'Over the last 28 days 3.00% of the people "Automation fails" reached clicked through over 2 posts, and 1.00% of those "n8n tutorials" reached over 2.',
        createdAt: now,
      })
      expect(entry?.evidence.postIds).toHaveLength(4)
      expect(entry?.evidence.numbers).toEqual([
        { label: '"Automation fails" clicks per reach (%)', value: 3 },
        { label: '"n8n tutorials" clicks per reach (%)', value: 1 },
        { label: '"Automation fails" reach per post', value: 1000 },
        { label: '"n8n tutorials" reach per post', value: 1000 },
        { label: '"Automation fails" weight (%)', value: 60 },
        { label: '"n8n tutorials" weight (%)', value: 40 },
      ])
      const [learning, ...others] = await memoriesOf(ctx, account._id, 'learning')
      expect(others).toEqual([])
      expect(learning).toMatchObject({
        actor: 'analyst',
        key: 'pillars',
        status: 'active',
        text:
          'Over the last 28 days 3.00% of the people "Automation fails" reached clicked through over 2 posts, and 1.00% of those "n8n tutorials" reached over 2. ' +
          'So "Automation fails" gets 60% of the evergreen plan and "n8n tutorials" 40%.',
        createdAt: now,
      })
      expect(await messagesOf(ctx, account._id)).toEqual([
        'I reviewed my strategy: I gave "Automation fails" more of the plan and "n8n tutorials" less. The Strategy page has the reasons.',
      ])
    })
  })

  it('writes nothing but the review time when nothing changes', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      const before = await journalOf(ctx, account._id)
      const now = Date.now()

      const outcome = await reviewStrategy(ctx, account, now)

      expect(outcome).toEqual({ changes: 0, goalNoteId: expect.any(String) })
      expect((await reload(ctx, account._id)).strategy).toEqual({ pillarWeights: [], reviewedAt: now })
      expect(await journalOf(ctx, account._id)).toEqual(before)
      expect(await messagesOf(ctx, account._id)).toEqual([])
      expect(await memoriesOf(ctx, account._id, 'learning')).toEqual([])
    })
  })
})

describe('community weights', () => {
  /** A community the account met, with its weight. */
  const met = (ctx: MutationCtx, account: Doc<'accounts'>, name: string, weight: number) =>
    ctx.db.insert('communities', {
      accountId: account._id,
      name,
      rulesText: 'Be kind.',
      selfPromotion: 'allowed',
      reason: 'the rules say so',
      weight,
      rulesReadAt: Date.now(),
    })

  it('sends more posts to the subreddit whose posts reach more, and leaves out one that removed a post', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit', handle: 'nora' })
      const now = Date.now()
      const n8nId = await met(ctx, account, 'n8n', 1)
      const zapierId = await met(ctx, account, 'zapier', 1)
      const removedId = await met(ctx, account, 'make', 1)
      await ctx.db.patch(removedId, { removedAt: now - DAY })
      const inCommunity = async (community: string, impressions: number) => {
        const post = await insertMeasuredPost(ctx, account, { postedAt: now - 5 * DAY, impressions, clicks: 0 })
        await ctx.db.patch(post._id, { community })
      }
      for (const impressions of [4000, 2000]) await inCommunity('n8n', impressions)
      for (const impressions of [1000, 0]) await inCommunity('zapier', impressions)
      await inCommunity('make', 30_000)

      const outcome = await reviewStrategy(ctx, account, now)
      expect(outcome.changes).toBe(1)
      const weights = await Promise.all([n8nId, zapierId, removedId].map(async (id) => (await ctx.db.get(id))?.weight))
      expect(weights).toEqual([0.6, 0.4, 1])
      const entry = (await journalOf(ctx, account._id)).find((candidate) => candidate.kind === 'community_weights')
      expect(entry?.text).toBe('r/n8n gets 60% of the posts, and r/zapier 40%.')
      expect(entry?.reason).toBe('Over the last 28 days r/n8n reached 3,000 per post over 2 and r/zapier 500 over 2.')
      expect((await messagesOf(ctx, account._id)).at(-1)).toContain('sent more posts to r/n8n and fewer to r/zapier')
    })
  })

  it('weighs no communities on Hacker News, where a post goes by its kind', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'hackernews', handle: 'nora' })
      await met(ctx, account, 'Show HN', 1)
      await met(ctx, account, 'Ask HN', 1)
      await reviewStrategy(ctx, account, Date.now())
      expect((await journalOf(ctx, account._id)).some((entry) => entry.kind === 'community_weights')).toBe(false)
    })
  })
})

describe('goal notes', () => {
  it('leaves one every review, naming the clicks against the span before, and retires the one before', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      const now = Date.now()
      await insertMeasuredPost(ctx, account, { postedAt: now - 3 * DAY, impressions: 1000, clicks: 1 })
      await insertMeasuredPost(ctx, account, { postedAt: now - 10 * DAY, impressions: 1000, clicks: 1 })
      await insertMeasuredPost(ctx, account, { postedAt: now - 40 * DAY, impressions: 1000, clicks: 1 })

      const first = await reviewStrategy(ctx, account, now - DAY)
      const second = await reviewStrategy(ctx, await reload(ctx, account._id), now)

      const notes = await memoriesOf(ctx, account._id, 'goal_note')
      expect(notes.map((note) => [note._id, note.status])).toEqual([
        [first.goalNoteId, 'superseded'],
        [second.goalNoteId, 'active'],
      ])
      expect(notes[0]?.supersededBy).toBe(second.goalNoteId)
      expect(notes[1]).toMatchObject({
        actor: 'analyst',
        text: '2 clicks on links to the product in the last 28 days, up from 1 in the 28 days before.',
        evidence: { postIds: [], signalIds: [] },
        createdAt: now,
      })
    })
  })

  it('says the trend in every direction, and leaves out what the platform does not count', () => {
    const standing = { windowDays: 28, reachLabel: 'Followers' }
    const line = (clicks: number | null, before: number | null, gained: number | null = null, gainedBefore: number | null = null) => ({
      clicks,
      gained,
      before: { clicks: before, gained: gainedBefore },
      mock: false,
    })
    expect(goalNoteText({ ...standing, line: line(null, null) })).toBe('Nothing read yet in the last 28 days.')
    expect(goalNoteText({ ...standing, line: line(0, 2) })).toBe(
      '0 clicks on links to the product in the last 28 days, down from 2 in the 28 days before.'
    )
    expect(goalNoteText({ ...standing, line: line(1, 1) })).toBe(
      '1 click on links to the product in the last 28 days, the same as in the 28 days before.'
    )
    expect(goalNoteText({ ...standing, line: line(null, null, 40, null) })).toBe('Followers +40 in the last 28 days.')
    expect(goalNoteText({ ...standing, line: line(3, 0, -2, 5) })).toBe(
      '3 clicks on links to the product in the last 28 days, up from 0 in the 28 days before. Followers −2 in the last 28 days, against +5 in the 28 days before.'
    )
  })
})
