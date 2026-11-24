import { STEPRADAR_PROTOCOL } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { askToListen } from './core/listening'
import { mockLlm } from './providers/llm/mock'
import type { ReplyBrief } from './providers/llm'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

afterEach(() => {
  vi.restoreAllMocks()
})

type T = ReturnType<typeof setup>

/** A Reddit account listening in r/n8n, its sweep asked, and the extension's token to answer it with. */
async function redditSweep(t: T) {
  const account = await t.run(async (ctx) => {
    const inserted = await insertAccount(ctx, { platform: 'reddit' })
    await ctx.db.patch(inserted._id, { listensIn: ['n8n'] })
    const fresh = await ctx.db.get(inserted._id)
    if (fresh) await askToListen(ctx, fresh, Date.now())
    return inserted
  })
  const token = await t.action(api.private.extension.createToken, {})
  const headers = {
    'Content-Type': 'application/json',
    'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
    Authorization: `Bearer ${token}`,
  }
  const { request } = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
  return { account, headers, requestId: request.id as string }
}

const COMMENTS = [
  {
    externalId: 't1_c1',
    author: 'opsjoe',
    text: 'Use a Wait node and a webhook.',
    url: 'https://old.reddit.com/r/n8n/comments/aaa111/x/c1/',
  },
  {
    externalId: 't1_c2',
    author: 'mira',
    text: 'Tally has a webhook, that works.',
    url: 'https://old.reddit.com/r/n8n/comments/aaa111/x/c2/',
  },
]

function post(discussion: typeof COMMENTS | undefined) {
  return {
    externalId: 't3_aaa111',
    url: 'https://old.reddit.com/r/n8n/comments/aaa111/',
    title: 'How do I send a form from an n8n workflow?',
    text: 'I want my n8n flow to send one customer a form and wait for the answers?',
    author: { handle: 'someone', name: 'someone' },
    postedAt: Date.now() - 3_600_000,
    comments: discussion?.length ?? 0,
    score: 3,
    community: 'n8n',
    ...(discussion === undefined ? {} : { discussion }),
  }
}

describe('the discussion a reply keeps', () => {
  it('keeps the comments the extension read under a Reddit post, and the writer reads them', async () => {
    const t = setup()
    const writes = vi.spyOn(mockLlm, 'writeReply')
    const { headers, requestId } = await redditSweep(t)
    const answer = { posts: [post(COMMENTS)], rules: '1. Be kind.' }
    const body = JSON.stringify({ requestId, answer })
    expect((await t.fetch('/extension/answer', { method: 'POST', headers, body })).status).toBe(200)
    await t.finishAllScheduledFunctions(() => {})

    const reply = await t.run(async (ctx) => ctx.db.query('replies').first())
    expect(reply?.status).toBe('draft')
    expect(reply?.discussion).toEqual([
      { author: 'opsjoe', text: 'Use a Wait node and a webhook.', accepted: false },
      { author: 'mira', text: 'Tally has a webhook, that works.', accepted: false },
    ])
    const brief: ReplyBrief | undefined = writes.mock.calls[0]?.[0]
    expect(brief?.discussion).toEqual(reply?.discussion)
  })

  it('tells the writer the comments were not read on a reply heard before they were kept, rather than that nobody answered', async () => {
    const t = setup()
    const writes = vi.spyOn(mockLlm, 'writeReply')
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await t.run(async (ctx) => {
      await ctx.db.insert('replies', {
        accountId: account._id,
        origin: 'search',
        inReplyTo: 't3_old111',
        thread: {
          url: 'https://old.reddit.com/r/n8n/comments/old111/',
          title: 'How do I send a form from an n8n workflow?',
          text: 'I want my n8n flow to send one customer a form?',
          postedAt: Date.now() - 3_600_000,
          author: { handle: 'someone', name: 'someone' },
          reach: 3,
          community: 'n8n',
        },
        fit: HEARD_FIT,
        status: 'heard',
        text: '',
        operatorAsked: false,
        heardAt: Date.now(),
        mock: true,
      })
    })
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })

    expect((await t.run(async (ctx) => ctx.db.query('replies').first()))?.discussion).toBeUndefined()
    expect(writes.mock.calls[0]?.[0].discussion).toBeNull()
  })
})
