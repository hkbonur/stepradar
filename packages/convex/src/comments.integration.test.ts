import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { instantAt } from './core/dates'
import type { PlatformComment } from './providers/platforms'
import { mockClassifier } from './providers/classifier/mock'
import { mockComments } from './providers/platforms/mock/items'
import { TIMEZONE, insertAccount, insertPostedReply } from '../test/fixtures'
import { setup } from '../test/setup'

// The mock reader's comments under the account's items; each test says which comments people wrote.
vi.mock('./providers/platforms/mock/items', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./providers/platforms/mock/items')>()
  return { ...actual, mockComments: vi.fn(actual.mockComments) }
})

type Test = ReturnType<typeof setup>

const HOUR = 3_600_000
const NOW = instantAt('2026-10-14', 12, TIMEZONE)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(mockComments).mockReset()
  vi.restoreAllMocks()
})

/** What people wrote under the account's items, as its platform reader lists them. */
function commentsWritten(comments: PlatformComment[]): void {
  vi.mocked(mockComments).mockReturnValue(async () => comments)
}

function comment(externalId: string, parentId: string, at: number): PlatformComment {
  return {
    externalId,
    parentId,
    author: { handle: 'dana_ops', name: 'Dana' },
    text: 'Which queue do you use for the retries?',
    url: `https://community.n8n.io/t/webhook-retries/${externalId}`,
    community: null,
    at,
  }
}

/** An account on the n8n Community with one reply posted an hour ago; returns the account and the posted reply's id there. */
async function withPostedReply(t: Test): Promise<{ account: Doc<'accounts'>; itemId: string }> {
  const account = await t.run((ctx) => insertAccount(ctx))
  const replyId = await t.run((ctx) => insertPostedReply(ctx, account, { heardAt: NOW - HOUR }))
  const reply = await t.run((ctx) => ctx.db.get(replyId))
  if (reply?.posted?.kind !== 'linked') throw new Error('the posted reply has no id')
  return { account, itemId: reply.posted.externalId }
}

async function poll(t: Test, account: Doc<'accounts'>) {
  const outcome = await t.action(internal.internal.comments.poll, { accountId: account._id })
  await t.finishAllScheduledFunctions(() => {})
  return outcome
}

describe('the comment poll', () => {
  it('stores each comment once, answers the fresh ones, and lets an old one go', async () => {
    const t = setup()
    const { account, itemId } = await withPostedReply(t)
    commentsWritten([comment('c-fresh', itemId, NOW - 10 * 60_000), comment('c-old', itemId, NOW - 72 * HOUR)])

    await poll(t, account)
    const comments = await t.run((ctx) => ctx.db.query('comments').collect())
    expect(comments.map((row) => [row.externalId, row.inReplyTo, row.status]).sort()).toEqual([
      ['c-fresh', itemId, 'new'],
      ['c-old', itemId, 'let_go'],
    ])
    // The fresh comment gets an answer draft, written whatever is left of the day's budget; the old one none.
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    const answers = replies.filter((reply) => reply.origin === 'comment')
    expect(answers.map((reply) => [reply.inReplyTo, reply.status])).toEqual([['c-fresh', 'draft']])

    // A second poll stores and answers nothing twice.
    await poll(t, account)
    expect(await t.run((ctx) => ctx.db.query('comments').collect())).toHaveLength(2)
    expect(await t.run((ctx) => ctx.db.query('replies').collect())).toHaveLength(replies.length)
  })

  it('marks a comment answered once the operator posts its answer, or the match sees their reply under it', async () => {
    const t = setup()
    const { account, itemId } = await withPostedReply(t)
    commentsWritten([comment('c-1', itemId, NOW - 10 * 60_000), comment('c-2', itemId, NOW - 20 * 60_000)])
    await poll(t, account)
    const answer = (await t.run((ctx) => ctx.db.query('replies').collect())).find((reply) => reply.inReplyTo === 'c-1')
    if (!answer) throw new Error('the comment has no answer draft')

    await t.mutation(api.private.replies.markPosted, { replyId: answer._id, text: answer.text })
    const status = async (externalId: string) =>
      (await t.run((ctx) => ctx.db.query('comments').collect())).find((row) => row.externalId === externalId)?.status
    expect(await status('c-1')).toBe('answered')

    // The operator answered the other one by hand; the match reads it as an item under the comment.
    await t.mutation(internal.internal.match.store, {
      accountId: account._id,
      items: [
        {
          externalId: '1990',
          parts: ['Redis, with a lock per event.'],
          postedAt: NOW,
          parentId: 'c-2',
          url: null,
          community: null,
        },
      ],
    })
    expect(await status('c-2')).toBe('answered')
  })

  it('reads only for accounts whose reader reads comments and that have something posted this week', async () => {
    const t = setup()
    const quiet = await t.run((ctx) => insertAccount(ctx, { handle: 'nora' }))
    const posted = await t.run((ctx) => insertAccount(ctx, { handle: 'nora_two' }))
    await t.run((ctx) => insertPostedReply(ctx, posted, { heardAt: NOW - HOUR }))
    // Neither the backend's Reddit reader nor a forum on other software reads comments.
    const reddit = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'nora_three' }))
    await t.run((ctx) => insertPostedReply(ctx, reddit, { heardAt: NOW - HOUR }))
    const zapier = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const }
    const byHand = await t.run((ctx) => insertAccount(ctx, { forum: zapier, handle: 'nora_four' }))
    await t.run((ctx) => insertPostedReply(ctx, byHand, { heardAt: NOW - HOUR }))
    await t.mutation(internal.internal.schedule.pollComments, {})
    const jobs = await t.run((ctx) => ctx.db.query('jobs').collect())
    expect(jobs.map((job) => job.accountId)).toEqual([posted._id])
    expect(jobs.map((job) => job.accountId)).not.toContain(quiet._id)
  })

  it('lets a comment go when its answer is passed on, and drafts the answers a failed pass left for the next poll', async () => {
    const t = setup()
    const { account, itemId } = await withPostedReply(t)
    commentsWritten([comment('c-1', itemId, NOW - 10 * 60_000)])
    const classify = mockClassifier.classify.bind(mockClassifier)
    vi.spyOn(mockClassifier, 'classify').mockRejectedValueOnce(new Error('the model is down'))
    await expect(poll(t, account)).rejects.toThrow('the model is down')
    expect(
      await t.run((ctx) =>
        ctx.db
          .query('replies')
          .withIndex('by_account_target', (q) => q.eq('accountId', account._id).eq('inReplyTo', 'c-1'))
          .first()
      )
    ).toBeNull()

    vi.spyOn(mockClassifier, 'classify').mockImplementation(classify)
    await poll(t, account)
    const answer = await t.run((ctx) =>
      ctx.db
        .query('replies')
        .withIndex('by_account_target', (q) => q.eq('accountId', account._id).eq('inReplyTo', 'c-1'))
        .first()
    )
    expect(answer?.status).toBe('draft')
    const status = async () => (await t.run((ctx) => ctx.db.query('comments').collect())).find((row) => row.externalId === 'c-1')?.status
    expect(await status()).toBe('new')
    if (!answer) throw new Error('no answer')
    await t.mutation(api.private.replies.skip, { replyId: answer._id })
    expect(await status()).toBe('let_go')
  })

  it('stores comments but drafts no answer while replies are off', async () => {
    const t = setup()
    const { account, itemId } = await withPostedReply(t)
    await t.run((ctx) => ctx.db.patch(account._id, { repliesPerDay: 0 }))
    commentsWritten([comment('c-1', itemId, NOW - 10 * 60_000)])
    await poll(t, account)
    expect((await t.run((ctx) => ctx.db.query('comments').collect())).map((row) => row.status)).toContain('new')
    expect((await t.run((ctx) => ctx.db.query('replies').collect())).filter((reply) => reply.origin !== 'search')).toEqual([])
    // No answer is coming, so the comment waits in the inbox for the operator's own words.
    const inbox = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(inbox.items.map((item) => (item.kind === 'comment' ? item.answer : item.kind))).toEqual(['replies_off'])
  })
})
