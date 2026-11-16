import { afterEach, describe, expect, it, vi } from 'vitest'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { addDays, dayKey, weekStart } from './core/dates'
import { nicheRoundup } from './core/niche'
import { mockLlm } from './providers/llm/mock'
import { TIMEZONE, insertAccount, insertPost } from '../test/fixtures'
import { setup } from '../test/setup'

afterEach(() => {
  vi.restoreAllMocks()
})

/** A thread the researcher found for the account, as `signalOf` keeps it. */
async function found(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  thread: { title: string; source?: Doc<'signals'>['source']; score: number; topics?: string[] }
): Promise<Id<'signals'>> {
  return ctx.db.insert('signals', {
    accountId: account._id,
    source: thread.source ?? 'reddit',
    externalId: thread.title,
    title: thread.title,
    url: `https://www.reddit.com/r/n8n/comments/${thread.title.length}/`,
    summary: `n8n, ${thread.score} points. What people said.`,
    score: thread.score,
    topics: thread.topics ?? ['n8n tutorials'],
    status: 'new',
    foundAt: Date.now(),
    publishedAt: Date.now(),
    mock: true,
  })
}

/** A signal as a post keeps the thread it is drawn from. */
async function threadOf(ctx: MutationCtx, signalId: Id<'signals'>) {
  const signal = await ctx.db.get(signalId)
  if (!signal) throw new Error('no signal')
  return { signalId, title: signal.title, summary: signal.summary, url: signal.url }
}

describe('what worked', () => {
  it("finds the round-up the questions on one pillar make among the account's unused threads", async () => {
    const t = setup()
    const questionIds = await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      // A question about the sponsor is one to answer: a round-up the dial leaves without the sponsor could not.
      await found(ctx, account, { title: 'Has anyone here tried Formstep?', score: 390, topics: ['webhooks'] })
      await found(ctx, account, { title: 'My weekly n8n setup', score: 40 })
      const questionIds = []
      for (const [index, title] of [
        'How do you retry a webhook?',
        'Why does my webhook run twice?',
        'Where do webhook errors go?',
        'Which webhook node do you use?',
      ].entries()) {
        questionIds.push(await found(ctx, account, { title, score: 20 + index, topics: ['webhooks'] }))
      }
      // A suggestion is no thread, and a used signal was drawn on already.
      await found(ctx, account, { title: 'How does an n8n webhook work?', source: 'search', score: 900, topics: ['webhooks'] })
      const used = await found(ctx, account, { title: 'What did a post already react to?', score: 900, topics: ['webhooks'] })
      await ctx.db.patch(used, { status: 'used' })
      await ctx.db.patch(account._id, { pillars: ['n8n tutorials', 'webhooks'] })
      return questionIds
    })
    const roundup = await t.run(async (ctx) => {
      const [account] = await ctx.db.query('accounts').collect()
      if (!account) throw new Error('no account')
      return nicheRoundup(ctx, account)
    })
    expect(roundup?.pillar).toBe('webhooks')
    expect(roundup?.questions.map((question) => question.signalId)).toEqual([...questionIds].reverse())
  })

  it('writes an older post modeled on a thread in its own words, and refuses a draft that copies it', async () => {
    const t = setup()
    const postId = await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      const signalId = await found(ctx, account, { title: 'I replaced three tools with one n8n flow', score: 400 })
      const post = await insertPost(ctx, account, {
        status: 'idea',
        plannedFor: addDays(dayKey(Date.now(), TIMEZONE), 1),
        pillar: 'n8n tutorials',
      })
      await ctx.db.patch(post._id, { basis: { kind: 'model', thread: await threadOf(ctx, signalId) }, length: 'medium' })
      return post._id
    })
    const write = vi.spyOn(mockLlm, 'writePost')
    await t.action(internal.internal.writer.writePost, { postId })
    expect(write.mock.calls[0]?.[0].basis).toEqual({
      kind: 'model',
      thread: {
        signalId: expect.any(String),
        title: 'I replaced three tools with one n8n flow',
        summary: 'n8n, 400 points. What people said.',
        url: expect.any(String),
      },
    })
    expect(await t.run((ctx) => ctx.db.get(postId))).toMatchObject({ status: 'draft' })

    // A model that hands back the thread's own words gets one try more, then the post fails with the reason.
    write.mockResolvedValue({ title: 'Tools', parts: ['I replaced three tools with one n8n flow, and here is how.'] })
    await t.run((ctx) => ctx.db.patch(postId, { status: 'idea' }))
    await expect(t.action(internal.internal.writer.writePost, { postId })).rejects.toThrow('The draft repeats the thread it is modeled on.')
  })

  it('writes a round-up from the questions it gathers', async () => {
    const t = setup()
    const postId = await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      const signalIds = []
      for (const title of [
        'How do you retry a webhook?',
        'Why does my webhook run twice?',
        'Where do webhook errors go?',
        'Which webhook node do you use?',
      ]) {
        signalIds.push(await found(ctx, account, { title, score: 20, topics: ['webhooks'] }))
      }
      const post = await insertPost(ctx, account, {
        status: 'idea',
        plannedFor: addDays(dayKey(Date.now(), TIMEZONE), 1),
        pillar: 'webhooks',
      })
      const questions = await Promise.all(signalIds.map((signalId) => threadOf(ctx, signalId)))
      await ctx.db.patch(post._id, { basis: { kind: 'roundup', pillar: 'webhooks', questions }, kind: 'thread', length: 'long' })
      return post._id
    })
    const write = vi.spyOn(mockLlm, 'writePost')
    await t.action(internal.internal.writer.writePost, { postId })
    const basis = write.mock.calls[0]?.[0].basis
    expect(basis?.kind === 'roundup' ? basis.questions.map((question) => question.title) : null).toEqual([
      'How do you retry a webhook?',
      'Why does my webhook run twice?',
      'Where do webhook errors go?',
      'Which webhook node do you use?',
    ])
    expect(await t.run((ctx) => ctx.db.get(postId))).toMatchObject({
      status: 'draft',
      title: expect.stringContaining('4 questions people asked about webhooks'),
    })
  })

  it('models no post on a thread that stood out: the plan reacts to it like any other signal', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    const standoutId = await t.run(async (ctx) => {
      const standoutId = await found(ctx, account, { title: 'I replaced three tools with one n8n flow', score: 400 })
      await found(ctx, account, { title: 'My weekly n8n setup', score: 40 })
      await found(ctx, account, { title: 'n8n release notes', score: 30 })
      return standoutId
    })
    const nextWeek = addDays(weekStart(dayKey(Date.now(), TIMEZONE)), 7)
    await t.mutation(internal.internal.writer.planWeek, { accountId: account._id, weekStart: nextWeek })
    const posts = await t.run((ctx) => ctx.db.query('posts').collect())
    expect(posts.length).toBeGreaterThan(0)
    expect(posts.filter((post) => post.basis !== undefined)).toEqual([])
    expect(posts.filter((post) => post.signalIds.includes(standoutId))).toHaveLength(1)
  })

  it('plans one round-up a week from the questions people asked, and draws on each question once', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'linkedin', handle: 'ada' }))
    const questionIds = await t.run(async (ctx) => {
      const ids = []
      for (const title of [
        'How do you retry a webhook?',
        'Why does my webhook run twice?',
        'Where do webhook errors go?',
        'Which webhook node do you use?',
      ]) {
        ids.push(await found(ctx, account, { title, source: 'forum', score: 20 }))
      }
      return ids
    })
    const nextWeek = addDays(weekStart(dayKey(Date.now(), TIMEZONE)), 7)
    await t.mutation(internal.internal.writer.planWeek, { accountId: account._id, weekStart: nextWeek })
    const roundups = async () => (await t.run((ctx) => ctx.db.query('posts').collect())).filter((post) => post.basis?.kind === 'roundup')
    expect(
      (await roundups()).map((post) =>
        post.basis?.kind === 'roundup' ? [post.basis.pillar, post.basis.questions.map((question) => question.signalId)] : null
      )
    ).toEqual([['n8n tutorials', questionIds]])
    const signals = await t.run((ctx) => Promise.all(questionIds.map((id) => ctx.db.get(id))))
    expect(signals.every((signal) => signal?.status === 'used')).toBe(true)

    // Four more questions the same week wait for the next: a week has one round-up.
    await t.run(async (ctx) => {
      for (const title of [
        'Do you log webhook bodies?',
        'Is a webhook queue worth it?',
        'How long do you keep webhook logs?',
        'Who alerts you on a webhook error?',
      ]) {
        await found(ctx, account, { title, source: 'forum', score: 20 })
      }
      for (const post of await ctx.db.query('posts').collect()) if (post.basis === undefined) await ctx.db.delete(post._id)
    })
    await t.mutation(internal.internal.writer.planWeek, { accountId: account._id, weekStart: nextWeek })
    expect(await roundups()).toHaveLength(1)
  })

  it('rounds up only questions that name a pillar, and takes a short title as the topic, not a copy', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await t.run(async (ctx) => {
      // Found by the account's niche alone, these are about no pillar of its own.
      for (const title of [
        'Is automation worth it?',
        'Why automate at all?',
        'Who automates their inbox?',
        'What did you automate first?',
      ]) {
        await found(ctx, account, { title, score: 20, topics: ['automation'] })
      }
    })
    expect(await t.run((ctx) => nicheRoundup(ctx, account))).toBeNull()

    const postId = await t.run(async (ctx) => {
      const signalId = await found(ctx, account, { title: 'Self-hosting n8n', score: 400 })
      const post = await insertPost(ctx, account, {
        status: 'idea',
        plannedFor: addDays(dayKey(Date.now(), TIMEZONE), 1),
        pillar: 'n8n tutorials',
      })
      await ctx.db.patch(post._id, { basis: { kind: 'model', thread: await threadOf(ctx, signalId) }, length: 'medium' })
      return post._id
    })
    vi.spyOn(mockLlm, 'writePost').mockResolvedValue({
      title: 'Self-hosting',
      parts: ['Self-hosting n8n took me one evening and saved a bill every month. Here is the part that broke first, and the fix.'],
    })
    await t.action(internal.internal.writer.writePost, { postId })
    expect(await t.run((ctx) => ctx.db.get(postId))).toMatchObject({ status: 'draft' })
  })
})
