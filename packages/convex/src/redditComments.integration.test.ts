import { STEPRADAR_PROTOCOL, type RedditReply } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { askToReadComments } from './core/comments'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type Test = ReturnType<typeof setup>

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 10, 23, 12)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

/** A reply of the account's that went out on Reddit as the comment `comment` under the post `post`, `ago` before now. */
async function postedOnReddit(
  t: Test,
  account: Doc<'accounts'>,
  where: { post: string; comment: string; ago: number; inReplyTo?: string }
): Promise<Id<'replies'>> {
  const at = NOW - where.ago
  const thread = `https://old.reddit.com/r/n8n/comments/${where.post}/webhook_retries/`
  return t.run((ctx) =>
    ctx.db.insert('replies', {
      accountId: account._id,
      origin: where.inReplyTo === undefined ? 'search' : 'comment',
      inReplyTo: where.inReplyTo ?? `t3_${where.post}`,
      thread: { url: thread, title: 'Webhook retries', text: 'A post', postedAt: at, author: null, reach: null, community: 'n8n' },
      fit: HEARD_FIT,
      status: 'posted',
      text: 'A reply.',
      operatorAsked: false,
      heardAt: at,
      writtenAt: at,
      posted: { kind: 'linked', at, url: `${thread}${where.comment}/`, externalId: `t1_${where.comment}` },
      mock: false,
    })
  )
}

async function redditAccount(t: Test): Promise<Doc<'accounts'>> {
  return t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
}

describe('the comments under the operator’s Reddit replies', () => {
  it('asks the extension every few hours to read each thread with a reply of the week, once while the ask is open', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await redditAccount(t)
    // Two of the operator's comments in one thread (a reply, then an answer to a comment under it), one in another.
    await postedOnReddit(t, account, { post: 'aaa', comment: 'c1', ago: HOUR })
    await postedOnReddit(t, account, { post: 'aaa', comment: 'c2', ago: 2 * HOUR, inReplyTo: 't1_x9' })
    await postedOnReddit(t, account, { post: 'bbb', comment: 'c3', ago: 3 * DAY })
    // A week is over for this one.
    await postedOnReddit(t, account, { post: 'ccc', comment: 'c4', ago: 8 * DAY })

    await t.mutation(internal.internal.schedule.redditComments, {})
    await t.mutation(internal.internal.schedule.redditComments, {})
    const asks = (await t.run((ctx) => ctx.db.query('requests').collect())).map((request) => request.ask)
    expect(asks).toHaveLength(2)
    expect(asks).toContainEqual({
      kind: 'read_comments',
      threadId: 't3_aaa',
      subreddit: 'n8n',
      items: expect.arrayContaining([
        { externalId: 't1_c1', url: 'https://old.reddit.com/r/n8n/comments/aaa/webhook_retries/c1/' },
        { externalId: 't1_c2', url: 'https://old.reddit.com/r/n8n/comments/aaa/webhook_retries/c2/' },
      ]),
      rules: true,
    })
    expect(asks.map((ask) => ask.kind === 'read_comments' && ask.threadId).sort()).toEqual(['t3_aaa', 't3_bbb'])
  })

  it('stores the replies the extension read as comments, each once, and drafts an answer to each', async () => {
    const t = setup()
    const account = await redditAccount(t)
    await postedOnReddit(t, account, { post: 'aaa', comment: 'c1', ago: HOUR })
    const reply = (id: string, parentId: string, author = 'dana_ops'): RedditReply => ({
      externalId: `t1_${id}`,
      parentId,
      author,
      text: 'Which queue do you use for the retries?',
      url: `https://old.reddit.com/r/n8n/comments/aaa/webhook_retries/${id}/`,
      postedAt: NOW - 10 * 60_000,
    })
    const replies = [
      reply('r1', 't1_c1'),
      // The operator's own words under their comment, and an answer to someone else, are no comment of theirs to answer.
      reply('r2', 't1_c1', 'Ada_Automates'),
      reply('r3', 't1_r1'),
    ]
    const token = await t.action(api.private.extension.createToken, {})
    const answerRead = async () => {
      await t.run(async (ctx) => {
        await askToReadComments(ctx, account, Date.now())
      })
      const headers = {
        'Content-Type': 'application/json',
        'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
        Authorization: `Bearer ${token}`,
      }
      const { request } = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
      const body = JSON.stringify({ requestId: request.id, answer: { replies, rules: request.ask.rules ? '1. Be kind.' : null } })
      expect((await t.fetch('/extension/answer', { method: 'POST', headers, body })).status).toBe(200)
      await t.finishAllScheduledFunctions(() => {})
    }

    await answerRead()
    const comments = await t.run((ctx) => ctx.db.query('comments').collect())
    expect(comments.map((row) => [row.externalId, row.inReplyTo, row.community, row.author.handle, row.status])).toEqual([
      ['t1_r1', 't1_c1', 'n8n', 'dana_ops', 'new'],
    ])
    const answers = (await t.run((ctx) => ctx.db.query('replies').collect())).filter((row) => row.origin === 'comment')
    expect(answers.map((row) => [row.inReplyTo, row.status])).toEqual([['t1_r1', 'draft']])
    const jobs = await t.run((ctx) => ctx.db.query('jobs').collect())
    expect(jobs.find((job) => job.kind === 'poll_comments')).toMatchObject({ status: 'done' })
    // The subreddit's rules came with the answer, so the next ask does not ask for them.
    expect(await t.run((ctx) => ctx.db.query('communities').first())).toMatchObject({ name: 'n8n', rulesText: '1. Be kind.' })
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).items.filter((item) => item.kind === 'comment')).toHaveLength(1)

    await answerRead()
    expect(await t.run((ctx) => ctx.db.query('comments').collect())).toHaveLength(1)
    const asked = (await t.run((ctx) => ctx.db.query('requests').collect())).map((request) => request.ask)
    expect(asked.map((ask) => ask.kind === 'read_comments' && ask.rules)).toEqual([true, false])
  })

  it('hands out no thread read whole, which nothing asks any more, and fails one still waiting', async () => {
    const t = setup()
    const account = await redditAccount(t)
    const ask = {
      kind: 'read_thread' as const,
      externalId: 't3_aaa',
      url: 'https://old.reddit.com/r/n8n/comments/aaa/',
      subreddit: 'n8n',
      rules: false,
    }
    const requestId = await t.run((ctx) =>
      ctx.db.insert('requests', { accountId: account._id, ask, status: { kind: 'queued' }, createdAt: NOW })
    )
    expect(await t.mutation(internal.internal.extension.claim, {})).toBeNull()
    expect((await t.run((ctx) => ctx.db.get(requestId)))?.status).toMatchObject({
      kind: 'failed',
      error: 'Stepradar no longer reads a thread whole.',
    })
  })
})
