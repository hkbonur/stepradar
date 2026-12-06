import { STEPRADAR_PROTOCOL } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { whyNoSubmit } from './core/posting'
import { askExtension, claimNext } from './core/requests'
import { HEARD_FIT, insertAccount, insertPostedReply } from '../test/fixtures'
import { setup } from '../test/setup'

const KEY = 'studio-key-0123456789abcdef0123456789abcdef'
const THREAD_URL = 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose/'

afterEach(() => vi.unstubAllEnvs())

type T = ReturnType<typeof setup>

/** A draft waiting for the operator, in r/n8n. */
async function insertDraft(ctx: MutationCtx, account: Doc<'accounts'>, externalId = 't3_1y3ft7h'): Promise<Id<'replies'>> {
  return ctx.db.insert('replies', {
    accountId: account._id,
    origin: 'search',
    inReplyTo: externalId,
    thread: {
      url: THREAD_URL,
      title: 'How did you choose?',
      text: 'Clinics or agencies?',
      postedAt: Date.now(),
      author: { handle: 'asker', name: 'asker' },
      reach: 4,
      community: 'n8n',
    },
    fit: HEARD_FIT,
    status: 'draft',
    text: 'Pick the one whose forms you already understand.',
    operatorAsked: false,
    heardAt: Date.now(),
    writtenAt: Date.now(),
    mock: false,
  })
}

async function redditWithDraft(t: T) {
  vi.stubEnv('PROVIDERS_MODE', 'real')
  await t.mutation(api.private.posting.claimStudioKey, { key: KEY })
  return t.run(async (ctx) => {
    const account = await insertAccount(ctx, { platform: 'reddit' })
    return { account, replyId: await insertDraft(ctx, account) }
  })
}

const TEXT = 'Pick the one whose forms you already understand; the rest follows.'

describe('the studio key', () => {
  it('goes to the first studio that asks, and to no other', async () => {
    const t = setup()
    await t.mutation(api.private.posting.claimStudioKey, { key: KEY })
    await expect(t.mutation(api.private.posting.claimStudioKey, { key: 'another-key-0123456789abcdef0123456789' })).rejects.toThrow(
      /studio key already/
    )
  })
})

describe('Submit', () => {
  it('asks the extension to post the approved text, once', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    await t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })
    const request = await t.run(async (ctx) => ctx.db.query('requests').first())
    expect(request?.ask).toEqual({ kind: 'post_reply', replyId, threadUrl: THREAD_URL, subreddit: 'n8n', text: TEXT })
    expect(await t.query(api.private.posting.states, { accountId: account._id })).toEqual({
      submits: true,
      posting: { [replyId]: { kind: 'posting' } },
    })
    await expect(t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })).rejects.toThrow(/posting it already/)
  })

  it('refuses a page that does not hold the studio key', async () => {
    const t = setup()
    const { replyId } = await redditWithDraft(t)
    await expect(t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: 'guessed' })).rejects.toThrow(/studio key/)
  })

  it('holds the edited text to the disclosure rules', async () => {
    const t = setup()
    const { replyId } = await redditWithDraft(t)
    await expect(t.mutation(api.private.posting.submit, { replyId, text: 'Formstep does exactly this.', key: KEY })).rejects.toThrow(
      /Formstep/
    )
  })

  it('posts in one community at most twice a day', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    await t.run(async (ctx) => {
      for (const _ of [1, 2]) {
        const id = await insertPostedReply(ctx, account, { heardAt: Date.now() - 3_600_000 })
        const reply = await ctx.db.get(id)
        if (reply) await ctx.db.patch(id, { thread: { ...reply.thread, community: 'n8n' } })
      }
    })
    await expect(t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })).rejects.toThrow(/2 replies in r\/n8n/)
  })

  it('marks the reply posted with the comment the extension read back, and says when Reddit shows other words', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    await t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })
    const token = await t.action(api.private.extension.createToken, {})
    const headers = {
      'Content-Type': 'application/json',
      'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
      Authorization: `Bearer ${token}`,
    }
    const { request } = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
    const permalink = `${THREAD_URL}od7k2p1/`
    const answer = { permalink, externalId: 't1_od7k2p1', text: `${TEXT} Edited by Reddit.`, already: false }
    expect(
      (await t.fetch('/extension/answer', { method: 'POST', headers, body: JSON.stringify({ requestId: request.id, answer }) })).status
    ).toBe(200)
    const reply = await t.run(async (ctx) => ctx.db.get(replyId))
    expect(reply).toMatchObject({
      status: 'posted',
      // The reply keeps the operator's approved words; what Reddit shows is said apart, below.
      text: TEXT,
      posted: { kind: 'linked', url: permalink, externalId: 't1_od7k2p1' },
    })
    expect((await t.query(api.private.posting.states, { accountId: account._id })).posting).toEqual({
      [replyId]: { kind: 'differs', approved: TEXT, shown: answer.text },
    })
  })

  it('says why the extension could not post, and lets the operator press Submit again', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    await t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })
    const token = await t.action(api.private.extension.createToken, {})
    const headers = {
      'Content-Type': 'application/json',
      'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
      Authorization: `Bearer ${token}`,
    }
    const { request } = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
    await t.fetch('/extension/fail', {
      method: 'POST',
      headers,
      body: JSON.stringify({ requestId: request.id, error: 'You are doing that too much.' }),
    })
    expect((await t.query(api.private.posting.states, { accountId: account._id })).posting).toEqual({
      [replyId]: { kind: 'failed', error: 'You are doing that too much.' },
    })
    await t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })
  })

  it('says a post waiting past half an hour for a closed Chrome will not go out, and takes Submit again', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    await t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })
    // Chrome stayed closed: nothing claimed the post.
    await t.run(async (ctx) => {
      const request = await ctx.db.query('requests').first()
      if (request) await ctx.db.patch(request._id, { createdAt: Date.now() - 31 * 60_000 })
    })
    expect((await t.query(api.private.posting.states, { accountId: account._id })).posting).toEqual({
      [replyId]: { kind: 'failed', error: expect.stringContaining('not posted within 30 minutes') },
    })
    await t.mutation(api.private.posting.submit, { replyId, text: TEXT, key: KEY })
    const statuses = (await t.run((ctx) => ctx.db.query('requests').collect())).map((request) => request.status.kind)
    expect(statuses).toEqual(['failed', 'queued'])
    expect((await t.query(api.private.posting.states, { accountId: account._id })).posting).toEqual({ [replyId]: { kind: 'posting' } })
  })

  it('is offered only where the extension posts: Reddit, in real mode', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'forum' }))
    expect((await t.query(api.private.posting.states, { accountId: account._id })).submits).toBe(false)
  })

  it('leaves a forum reply to the operator, in real mode too', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'forum' }))
    const reply = await t.run(async (ctx) => ctx.db.get(await insertDraft(ctx, account, '296315')))
    if (reply === null) throw new Error('reply vanished')
    expect(whyNoSubmit(account, reply)).toBe('Stepradar posts only on Reddit, through its extension: post this one yourself.')
  })

  it('takes a markdown draft as posted as approved, once Reddit rendered it', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    const markdown = 'Pick **one**:\n\n- the forms you know\n- the rest later'
    await t.mutation(api.private.posting.submit, { replyId, text: markdown, key: KEY })
    const token = await t.action(api.private.extension.createToken, {})
    const headers = {
      'Content-Type': 'application/json',
      'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
      Authorization: `Bearer ${token}`,
    }
    const { request } = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
    const answer = {
      permalink: `${THREAD_URL}c2/`,
      externalId: 't1_c2',
      text: 'Pick one: the forms you know the rest later',
      already: false,
    }
    await t.fetch('/extension/answer', { method: 'POST', headers, body: JSON.stringify({ requestId: request.id, answer }) })
    expect((await t.query(api.private.posting.states, { accountId: account._id })).posting).toEqual({})
    expect((await t.run(async (ctx) => ctx.db.get(replyId)))?.text).toBe(markdown)
  })

  it('posts on a thread only: an answer to a comment is the operator’s to post', async () => {
    const t = setup()
    const { account } = await redditWithDraft(t)
    const answerId = await t.run(async (ctx) => insertDraft(ctx, account, 't1_c9'))
    await expect(t.mutation(api.private.posting.submit, { replyId: answerId, text: TEXT, key: KEY })).rejects.toThrow(
      /only a reply to a thread/
    )
  })

  it('hands a post out before any read, and never one whose draft no longer waits or that waited half an hour', async () => {
    const t = setup()
    const { account, replyId } = await redditWithDraft(t)
    const now = Date.now()
    const ids = await t.run(async (ctx) => {
      const read = await askExtension(
        ctx,
        account._id,
        { kind: 'read_subreddit', subreddit: 'n8n', since: 0, limit: 10, known: [], rules: false },
        now - 60_000
      )
      const skipped = await insertDraft(ctx, account, 't3_skipped')
      const old = await insertDraft(ctx, account, 't3_old')
      const ask = (id: string) => ({ kind: 'post_reply' as const, replyId: id, threadUrl: THREAD_URL, subreddit: 'n8n', text: TEXT })
      const gone = await askExtension(ctx, account._id, ask(skipped), now - 30_000)
      await ctx.db.patch(skipped, { status: 'skipped' })
      const stale = await askExtension(ctx, account._id, ask(old), now - 31 * 60_000)
      const fresh = await askExtension(ctx, account._id, ask(replyId), now - 10_000)
      return { read, gone, stale, fresh }
    })
    const first = await t.run(async (ctx) => claimNext(ctx, now))
    expect(first?._id).toBe(ids.fresh)
    expect((await t.run(async (ctx) => claimNext(ctx, now)))?._id).toBe(ids.read)
    const { gone, stale } = await t.run(async (ctx) => ({ gone: await ctx.db.get(ids.gone), stale: await ctx.db.get(ids.stale) }))
    expect(gone?.status).toMatchObject({ kind: 'failed', error: expect.stringMatching(/no longer waits/) })
    expect(stale?.status).toMatchObject({ kind: 'failed', error: expect.stringMatching(/press Post to Reddit again/) })
  })
})
