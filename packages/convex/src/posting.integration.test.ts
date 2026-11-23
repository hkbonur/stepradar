import { EXTENSION_PROTOCOL } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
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
      'X-Stepradar-Protocol': String(EXTENSION_PROTOCOL),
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
      text: answer.text,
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
      'X-Stepradar-Protocol': String(EXTENSION_PROTOCOL),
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

  it('is offered only where the extension posts: Reddit, in real mode', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'hackernews' }))
    expect((await t.query(api.private.posting.states, { accountId: account._id })).submits).toBe(false)
  })
})
