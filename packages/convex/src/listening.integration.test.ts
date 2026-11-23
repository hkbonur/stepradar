import { EXTENSION_PROTOCOL } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { askToListen } from './core/listening'
import { HEARD_FIT, insertAccount, insertPostedReply } from '../test/fixtures'
import { setup } from '../test/setup'

const NOW = Date.UTC(2026, 10, 23, 12)

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('the subreddits a Reddit account listens in', () => {
  it('keeps each subreddit once, however the operator wrote it', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await t.mutation(api.private.accounts.setListensIn, {
      accountId: account._id,
      communities: ['r/n8n', 'https://www.reddit.com/r/SaaS/', 'N8N', ' '],
    })
    expect((await t.run(async (ctx) => ctx.db.get(account._id)))?.listensIn).toEqual(['n8n', 'SaaS'])
    await expect(t.mutation(api.private.accounts.setListensIn, { accountId: account._id, communities: ['u/someone'] })).rejects.toThrow(
      /"u\/someone" is no subreddit/
    )
  })

  it('is a Reddit account’s only', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'hackernews' }))
    await expect(t.mutation(api.private.accounts.setListensIn, { accountId: account._id, communities: ['n8n'] })).rejects.toThrow(/Reddit/)
  })
})

describe('listening on Reddit through the extension', () => {
  it('asks the extension to read each subreddit every hour, with the rules only where they are not fresh', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run(async (ctx) => {
      const inserted = await insertAccount(ctx, { platform: 'reddit' })
      await ctx.db.patch(inserted._id, { listensIn: ['n8n', 'SaaS'] })
      await ctx.db.insert('communities', {
        accountId: inserted._id,
        name: 'n8n',
        rulesText: 'Be kind.',
        selfPromotion: 'allowed',
        reason: 'no rule against it',
        rulesReadAt: NOW - 60_000,
      })
      return inserted
    })
    // A thread the account answered is not read whole again; one from before the freshness window is not read at all.
    const answered = await t.run(async (ctx) => {
      const id = await insertPostedReply(ctx, account, { heardAt: NOW - 3_600_000 })
      await insertPostedReply(ctx, account, { heardAt: NOW - 90 * 86_400_000 })
      return (await ctx.db.get(id))?.inReplyTo
    })
    await t.mutation(internal.internal.schedule.listen, {})
    const { requests, jobs } = await t.run(async (ctx) => ({
      requests: await ctx.db.query('requests').collect(),
      jobs: await ctx.db.query('jobs').collect(),
    }))
    expect(
      requests.map((request) => [request.accountId, request.ask.subreddit, request.ask.kind === 'read_subreddit' && request.ask.rules])
    ).toEqual([
      [account._id, 'n8n', false],
      [account._id, 'SaaS', true],
    ])
    const first = requests[0]?.ask
    if (first?.kind !== 'read_subreddit') throw new Error('the sweep asked for no subreddit')
    expect(first.since).toBeLessThan(NOW)
    expect(first.known).toEqual([answered])
    expect(jobs.filter((job) => job.kind === 'listen')).toEqual([])
  })

  it('says to add subreddits when the operator asks to listen on a Reddit account without any', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await expect(t.mutation(api.private.replies.listenNow, { accountId: account._id })).rejects.toThrow(/subreddits/)
  })

  it('hears what the extension read as a sweep of its own, and keeps the subreddit’s rules', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const inserted = await insertAccount(ctx, { platform: 'reddit' })
      await ctx.db.patch(inserted._id, { listensIn: ['n8n'] })
      return inserted
    })
    await t.run(async (ctx) => {
      const fresh = await ctx.db.get(account._id)
      if (fresh) await askToListen(ctx, fresh, Date.now())
    })
    const token = await t.action(api.private.extension.createToken, {})
    const headers = {
      'Content-Type': 'application/json',
      'X-Stepradar-Protocol': String(EXTENSION_PROTOCOL),
      Authorization: `Bearer ${token}`,
    }
    const { request } = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
    const post = (id: string, title: string) => ({
      externalId: `t3_${id}`,
      url: `https://old.reddit.com/r/n8n/comments/${id}/`,
      title,
      text: `${title} I have tried Typeform and Tally and neither sends a form from inside a workflow.`,
      author: { handle: 'someone', name: 'someone' },
      postedAt: Date.now() - 3_600_000,
      comments: 2,
      score: 3,
      community: 'n8n',
    })
    const answer = {
      posts: [post('aaa111', 'How do I send a form from an n8n workflow?'), post('bbb222', 'Which form tool for agents?')],
      rules: '1. No spam.',
    }
    expect(
      (await t.fetch('/extension/answer', { method: 'POST', headers, body: JSON.stringify({ requestId: request.id, answer }) })).status
    ).toBe(200)
    await t.finishAllScheduledFunctions(() => {})

    const { jobs, community, heard } = await t.run(async (ctx) => ({
      jobs: await ctx.db.query('jobs').collect(),
      community: await ctx.db.query('communities').first(),
      heard: [...(await ctx.db.query('replies').collect()), ...(await ctx.db.query('droppedThreads').collect())].length,
    }))
    const listen = jobs.find((job) => job.kind === 'listen')
    expect(listen).toMatchObject({ status: 'done', accountId: account._id, requestId: request.id })
    expect(listen?.result).toMatchObject({ read: 2 })
    expect(heard).toBe(2)
    expect(community).toMatchObject({ name: 'n8n', rulesText: '1. No spam.' })
  })
})

describe('a Reddit thread the web search found', () => {
  it('is read whole by the extension, so the writer drafts from it without a paste', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const url = 'https://www.reddit.com/r/nocode/comments/abc123/which_form_tool/'
    await t.mutation(internal.internal.webSearch.storeFoundMutation, {
      accountId: account._id,
      found: [
        {
          externalId: 't3_abc123',
          thread: {
            url,
            title: 'Which form tool for agents?',
            text: 'A snippet…',
            postedAt: Date.now() - 3_600_000,
            author: null,
            reach: null,
            community: 'nocode',
          },
          names: null,
          fit: HEARD_FIT,
        },
      ],
      mock: false,
    })
    const request = await t.run(async (ctx) => ctx.db.query('requests').first())
    expect(request?.ask).toEqual({ kind: 'read_thread', externalId: 't3_abc123', url, subreddit: 'nocode', rules: true })

    vi.stubEnv('PROVIDERS_MODE', 'mock')
    const token = await t.action(api.private.extension.createToken, {})
    const headers = {
      'Content-Type': 'application/json',
      'X-Stepradar-Protocol': String(EXTENSION_PROTOCOL),
      Authorization: `Bearer ${token}`,
    }
    const claimed = await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
    const post = {
      externalId: 't3_abc123',
      url: 'https://old.reddit.com/r/nocode/comments/abc123/which_form_tool/',
      title: 'Which form tool for agents?',
      text: 'My agent needs a customer to fill a form mid-workflow. Tally cannot be sent from inside n8n. What do you use?',
      author: { handle: 'asker', name: 'asker' },
      postedAt: Date.now() - 3_600_000,
      comments: 4,
      score: 7,
      community: 'nocode',
    }
    const answered = await t.fetch('/extension/answer', {
      method: 'POST',
      headers,
      body: JSON.stringify({ requestId: claimed.request.id, answer: { post, rules: '1. No spam.' } }),
    })
    expect(answered.status).toBe(200)
    await t.finishAllScheduledFunctions(() => {})

    const { reply, community, jobs } = await t.run(async (ctx) => ({
      reply: await ctx.db.query('replies').first(),
      community: await ctx.db.query('communities').first(),
      jobs: await ctx.db.query('jobs').collect(),
    }))
    expect(reply?.thread).toMatchObject({ text: post.text, author: post.author })
    expect(reply?.operatorAsked).toBe(false)
    expect(reply?.status).not.toBe('unread')
    expect(community).toMatchObject({ name: 'nocode', rulesText: '1. No spam.' })
    expect(jobs.find((job) => job.kind === 'listen')).toMatchObject({ status: 'done' })
    expect(jobs.some((job) => job.kind === 'write_replies')).toBe(true)
  })
})
