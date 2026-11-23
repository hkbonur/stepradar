import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { insertAccount } from '../test/fixtures'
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
    await t.mutation(internal.internal.schedule.listen, {})
    const { requests, jobs } = await t.run(async (ctx) => ({
      requests: await ctx.db.query('requests').collect(),
      jobs: await ctx.db.query('jobs').collect(),
    }))
    expect(requests.map((request) => [request.accountId, request.ask.subreddit, request.ask.rules])).toEqual([
      [account._id, 'n8n', false],
      [account._id, 'SaaS', true],
    ])
    expect(requests[0]?.ask.since).toBeLessThan(NOW)
    expect(jobs.filter((job) => job.kind === 'listen')).toEqual([])
  })

  it('says to add subreddits when the operator asks to listen on a Reddit account without any', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await expect(t.mutation(api.private.replies.listenNow, { accountId: account._id })).rejects.toThrow(/subreddits/)
  })
})
