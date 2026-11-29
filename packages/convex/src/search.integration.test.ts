import { DAY_MS, STEPRADAR_PROTOCOL, profileSearchQueries, type SponsorProfile } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { askToListen } from './core/listening'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const NOW = Date.UTC(2026, 10, 24, 9, 30)
const PROFILE: SponsorProfile = { competitors: ['Jotform', 'Content Snare'], searchTerms: ['client portal', 'intake'] }

afterEach(() => {
  vi.useRealTimers()
})

/** A Reddit account listening in r/n8n, its workspace with a profile to search by. */
async function redditAccount(t: ReturnType<typeof setup>): Promise<Doc<'accounts'>> {
  return t.run(async (ctx) => {
    const inserted = await insertAccount(ctx, { platform: 'reddit' })
    await ctx.db.patch(inserted._id, { listensIn: ['n8n'] })
    await ctx.db.patch(inserted.workspaceId, { sponsorProfile: PROFILE })
    const account = await ctx.db.get(inserted._id)
    if (account === null) throw new Error('account vanished')
    return account
  })
}

/** The extension's side of the backend: claim the next request, answer it. */
async function extension(t: ReturnType<typeof setup>) {
  const token = await t.action(api.private.extension.createToken, {})
  const headers = {
    'Content-Type': 'application/json',
    'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
    Authorization: `Bearer ${token}`,
  }
  return {
    claim: async () => (await (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()).request,
    answer: async (requestId: string, answer: unknown) =>
      (await t.fetch('/extension/answer', { method: 'POST', headers, body: JSON.stringify({ requestId, answer }) })).status,
  }
}

/** A post as the extension reads it whole, in a subreddit the account does not list. */
function found(id: string, text: string, fields: Record<string, unknown> = {}) {
  return {
    externalId: `t3_${id}`,
    url: `https://old.reddit.com/r/smallbusiness/comments/${id}/`,
    title: `Post ${id}`,
    text,
    author: { handle: `author_${id}`, name: `author_${id}` },
    postedAt: Date.now() - 3_600_000,
    comments: 0,
    score: 2,
    community: 'smallbusiness',
    discussion: [],
    query: '"Jotform alternative"',
    ...fields,
  }
}

describe('searching Reddit through the extension', () => {
  it('asks with each sweep for a few of the profile’s queries in turn, with the posts known and the rules already fresh', async () => {
    const t = setup()
    const account = await redditAccount(t)
    await t.run(async (ctx) => {
      await ctx.db.insert('communities', {
        accountId: account._id,
        name: 'smallbusiness',
        rulesText: 'Be kind.',
        selfPromotion: 'unknown',
        reason: 'says nothing',
        rulesReadAt: NOW - DAY_MS,
      })
      await askToListen(ctx, account, NOW)
    })
    const search = await t.run(async (ctx) =>
      (await ctx.db.query('requests').collect()).find((request) => request.ask.kind === 'search_reddit')
    )
    if (search?.ask.kind !== 'search_reddit') throw new Error('the sweep searched nothing')
    expect(search.ask.queries).toHaveLength(4)
    expect(profileSearchQueries('Formstep', PROFILE).map((query) => query.q)).toEqual(expect.arrayContaining(search.ask.queries))
    expect(search.ask).toMatchObject({ rulesFresh: ['smallbusiness'], limit: 10, known: [] })

    // A search still waiting is not asked twice; the next hour's, once this one is answered, asks the next queries.
    await t.run(async (ctx) => askToListen(ctx, account, NOW + 60_000))
    expect(
      (await t.run(async (ctx) => ctx.db.query('requests').collect())).filter((request) => request.ask.kind === 'search_reddit')
    ).toHaveLength(1)
    await t.run(async (ctx) => {
      await ctx.db.patch(search._id, { status: { kind: 'failed', at: NOW, error: 'closed' } })
      await askToListen(ctx, account, NOW + 3_600_000)
    })
    const next = (await t.run(async (ctx) => ctx.db.query('requests').collect())).filter(
      (request) => request.ask.kind === 'search_reddit'
    )[1]
    if (next?.ask.kind !== 'search_reddit') throw new Error('the next sweep searched nothing')
    expect(next.ask.queries).not.toEqual(search.ask.queries)
  })

  it('hears what the search found anywhere on Reddit, reads the rules there, and counts it under its query', async () => {
    const t = setup()
    const account = await redditAccount(t)
    await t.run(async (ctx) => askToListen(ctx, account, Date.now()))
    const chrome = await extension(t)
    // The sweep of r/n8n first, with nothing new.
    expect(await chrome.answer((await chrome.claim()).id, { posts: [], rules: null })).toBe(200)
    const request = await chrome.claim()
    expect(request.ask.kind).toBe('search_reddit')
    const answer = {
      posts: [
        found('keep1', 'Which tool for n8n intake forms? I need a Jotform alternative for one client at a time?'),
        found('drop1', 'Best pizza in Oslo?', { query: '"client portal"' }),
      ],
      rules: [{ subreddit: 'smallbusiness', rules: '1. Be kind.' }],
    }
    expect(await chrome.answer(request.id, answer)).toBe(200)
    await t.finishAllScheduledFunctions(() => {})

    const { reply, community } = await t.run(async (ctx) => ({
      reply: await ctx.db.query('replies').first(),
      community: await ctx.db.query('communities').first(),
    }))
    expect(reply).toMatchObject({ inReplyTo: 't3_keep1', names: 'Jotform', thread: { community: 'smallbusiness' } })
    expect(community).toMatchObject({ name: 'smallbusiness', rulesText: '1. Be kind.' })
    const page = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(page?.asked.filter((asked) => asked.count.read > 0)).toEqual([
      { query: '"Jotform alternative"', count: { read: 1, kept: 1 }, always: false },
      { query: '"client portal"', count: { read: 1, kept: 0 }, always: false },
    ])
    // Found by the search, not by a sweep of the subreddit: r/n8n read nothing.
    expect(page?.communities).toEqual([expect.objectContaining({ name: 'n8n', heard: { read: 0, kept: 0 } })])
  })

  it('reads the comments under a post for the need, and keeps a commenter stuck with a competitor as the switcher', async () => {
    const t = setup()
    const account = await redditAccount(t)
    await t.run(async (ctx) => askToListen(ctx, account, Date.now()))
    const chrome = await extension(t)
    const sweep = await chrome.claim()
    const comment = {
      externalId: 't1_c0mm3nt',
      author: 'ops_lead',
      text: 'We use Jotform but chasing clients for documents is painful, the n8n retries keep failing.',
      url: 'https://old.reddit.com/r/n8n/comments/talk1/post/c0mm3nt/',
    }
    const post = {
      ...found('talk1', 'What does your client onboarding look like?', { community: 'n8n', discussion: [comment] }),
      url: 'https://old.reddit.com/r/n8n/comments/talk1/',
    }
    const { query: _query, ...swept } = post
    expect(await chrome.answer(sweep.id, { posts: [swept], rules: '1. No spam.' })).toBe(200)
    await t.finishAllScheduledFunctions(() => {})

    const { switcher, reply } = await t.run(async (ctx) => ({
      switcher: await ctx.db.query('switchers').first(),
      reply: await ctx.db.query('replies').first(),
    }))
    expect(switcher).toMatchObject({
      externalId: 't1_c0mm3nt',
      author: { handle: 'ops_lead' },
      text: comment.text,
      url: comment.url,
      title: 'Post talk1',
      stuckWith: { competitor: 'Jotform' },
    })
    // The need shows in the comment, so the thread itself is kept for a reply too.
    expect(reply).toMatchObject({ inReplyTo: 't3_talk1' })
    const page = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(page?.communities).toEqual([expect.objectContaining({ name: 'n8n', heard: { read: 1, kept: 1 } })])
  })
})

describe('what the listener read and kept in each place', () => {
  it('sums the last 30 days by community and by query, and forgets the days before', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    const t = setup()
    const account = await redditAccount(t)
    const today = NOW - (NOW % DAY_MS)
    await t.run(async (ctx) => {
      const count = (day: number, place: Doc<'listenCounts'>['place'], read: number, kept: number) =>
        ctx.db.insert('listenCounts', { accountId: account._id, day, place, read, kept })
      await count(today, { kind: 'community', name: 'n8n' }, 12, 0)
      await count(today - 10 * DAY_MS, { kind: 'community', name: 'N8N' }, 11, 0)
      await count(today - 40 * DAY_MS, { kind: 'community', name: 'n8n' }, 50, 9)
      await count(today - DAY_MS, { kind: 'search', query: 'intake' }, 3, 1)
      await count(today, { kind: 'search', query: 'Jotform vs' }, 7, 0)
      await ctx.db.patch(account._id, { searches: ['Jotform vs', 'intake'] })
    })
    const page = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(page?.communities).toEqual([expect.objectContaining({ name: 'n8n', heard: { read: 23, kept: 0 } })])
    // Each query asked now, in the sweeps' order, the sponsor's name first: one never counted read nothing.
    expect(page?.asked).toEqual([
      { query: 'Formstep', count: { read: 0, kept: 0 }, always: true },
      { query: 'Jotform vs', count: { read: 7, kept: 0 }, always: false },
      { query: 'intake', count: { read: 3, kept: 1 }, always: false },
    ])

    // The empty inbox reads the same counts across the accounts that listen: since when, where it found someone, where
    // it read often and found nobody. A paused account counts for nothing.
    const paused = await t.run((ctx) => insertAccount(ctx, { handle: 'idle_ida', platform: 'reddit' }))
    await t.run(async (ctx) => {
      await ctx.db.patch(paused._id, { paused: true })
      await ctx.db.insert('listenCounts', {
        accountId: paused._id,
        day: today,
        place: { kind: 'community', name: 'saas' },
        read: 40,
        kept: 4,
      })
    })
    const summary = await t.query(api.private.listening.summary, { now: NOW })
    expect(summary).toMatchObject({ accounts: 1, counted: { kind: 'since', day: today - 10 * DAY_MS }, read: 33, kept: 1 })
    expect(summary.found).toEqual([
      { account: expect.objectContaining({ _id: account._id }), place: { kind: 'search', query: 'intake' }, count: { read: 3, kept: 1 } },
    ])
    expect(summary.quiet).toEqual([
      {
        account: expect.objectContaining({ _id: account._id }),
        place: { kind: 'community', name: expect.stringMatching(/^n8n$/i) },
        count: { read: 23, kept: 0 },
      },
    ])
  })

  it('offers the subreddits where search found someone and the account does not listen', async () => {
    const t = setup()
    const account = await redditAccount(t)
    const found = (id: string, community: string, origin: 'search' | 'comment' = 'search', daysAgo = 0) =>
      t.run((ctx) =>
        ctx.db.insert('replies', {
          accountId: account._id,
          origin,
          inReplyTo: id,
          thread: {
            url: `https://www.reddit.com/r/${community}/comments/${id}/`,
            title: null,
            text: 'Which intake tool?',
            postedAt: Date.now(),
            author: { handle: 'dana', name: 'dana' },
            reach: 4,
            community,
          },
          fit: HEARD_FIT,
          status: 'skipped',
          text: '',
          operatorAsked: false,
          heardAt: Date.now() - daysAgo * DAY_MS,
          mock: true,
        })
      )
    await found('t3_a', 'Accounting')
    await found('t3_b', 'accounting')
    await found('t3_c', 'LawFirm')
    // Listened in already, answered under its own item, or found too long ago: not offered.
    await found('t3_d', 'N8N')
    await found('t3_e', 'saas', 'comment')
    await found('t3_f', 'smallbusiness', 'search', 40)
    const page = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(page?.offered).toEqual([
      { name: 'Accounting', found: 2 },
      { name: 'LawFirm', found: 1 },
    ])
  })

  it('counts over the whole window once its first day is forgotten', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    const t = setup()
    const account = await redditAccount(t)
    const today = NOW - (NOW % DAY_MS)
    await t.run((ctx) =>
      ctx.db.insert('listenCounts', {
        accountId: account._id,
        day: today - 29 * DAY_MS,
        place: { kind: 'community', name: 'n8n' },
        read: 2,
        kept: 0,
      })
    )
    expect((await t.query(api.private.listening.summary, { now: NOW })).counted).toEqual({ kind: 'window', days: 30 })
  })

  it('says nothing was counted while no account has swept', async () => {
    const t = setup()
    await redditAccount(t)
    expect(await t.query(api.private.listening.summary, { now: Date.now() })).toEqual({
      accounts: 1,
      counted: { kind: 'none' },
      read: 0,
      kept: 0,
      found: [],
      quiet: [],
    })
  })
})
