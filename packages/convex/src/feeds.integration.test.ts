import { STEPRADAR_PROTOCOL, profileSearchQueries, type SponsorProfile } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { askToListen } from './core/listening'
import { whyNoSubmit } from './core/posting'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const PROFILE: SponsorProfile = { competitors: ['Tally'], searchTerms: ['intake forms'] }

afterEach(() => {
  vi.unstubAllEnvs()
})

/** An account on X or LinkedIn, its workspace with a profile to search by. */
async function feedAccount(t: ReturnType<typeof setup>, platform: 'x' | 'linkedin'): Promise<Doc<'accounts'>> {
  return t.run(async (ctx) => {
    const inserted = await insertAccount(ctx, { platform, handle: platform === 'x' ? 'ada_builds' : 'ada-lind' })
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

describe('searching X and LinkedIn through the extension (ADR 0013)', () => {
  it('asks only for a search of the site, by the profile’s queries, with no subreddit and no rules', async () => {
    const t = setup()
    for (const platform of ['x', 'linkedin'] as const) {
      const account = await feedAccount(t, platform)
      await t.run(async (ctx) => askToListen(ctx, account, Date.now()))
      const asks = await t.run(async (ctx) =>
        (await ctx.db.query('requests').collect()).filter((request) => request.accountId === account._id).map((request) => request.ask)
      )
      expect(asks).toEqual([expect.objectContaining({ kind: platform === 'x' ? 'search_x' : 'search_linkedin', limit: 10, known: [] })])
      const [ask] = asks
      if (ask?.kind !== 'search_x' && ask?.kind !== 'search_linkedin') throw new Error('the sweep searched nothing')
      expect(profileSearchQueries('Formstep', PROFILE).map((query) => query.q)).toEqual(expect.arrayContaining(ask.queries))
    }
  })

  it('hears a post found on X as a thread with no title and no community, under the query that found it', async () => {
    const t = setup()
    const account = await feedAccount(t, 'x')
    await t.run(async (ctx) => askToListen(ctx, account, Date.now()))
    const chrome = await extension(t)
    const request = await chrome.claim()
    expect(request.ask.kind).toBe('search_x')
    const post = (id: string, text: string, query: string) => ({
      externalId: id,
      url: `https://x.com/mara_builds/status/${id}`,
      text,
      author: { handle: 'mara_builds', name: 'Mara Lind' },
      postedAt: Date.now() - 3_600_000,
      reach: 12,
      query,
    })
    const answer = {
      posts: [
        post(
          '2125643364414488587',
          'Looking for a Tally alternative for n8n intake forms, one client at a time. Which tool?',
          '"Tally alternative"'
        ),
        post('2125643364414488588', 'Best pizza in Oslo?', '"intake forms"'),
      ],
    }
    expect(await chrome.answer(request.id, answer)).toBe(200)
    await t.finishAllScheduledFunctions(() => {})

    const reply = await t.run(async (ctx) => ctx.db.query('replies').first())
    expect(reply).toMatchObject({
      inReplyTo: '2125643364414488587',
      names: 'Tally',
      thread: { title: null, community: null, reach: 12, url: 'https://x.com/mara_builds/status/2125643364414488587' },
    })
    const page = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(page?.asked.filter((asked) => asked.count.read > 0)).toEqual([
      { query: '"Tally alternative"', count: { read: 1, kept: 1 }, always: false },
      { query: '"intake forms"', count: { read: 1, kept: 0 }, always: false },
    ])
    expect(page?.communities).toEqual([])
  })

  it('refuses an X answer that names a post by anything but its status id', async () => {
    const t = setup()
    const account = await feedAccount(t, 'x')
    await t.run(async (ctx) => askToListen(ctx, account, Date.now()))
    const chrome = await extension(t)
    const request = await chrome.claim()
    const wrong = { externalId: 'urn:li:share:1', url: 'https://x.com/a/status/1', text: 'x', author: { handle: 'a', name: 'a' } }
    expect(await chrome.answer(request.id, { posts: [{ ...wrong, postedAt: 0, reach: 0, query: 'q' }] })).toBe(400)
  })

  it('posts nothing there itself: the operator posts a reply on X or LinkedIn by hand', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    for (const platform of ['x', 'linkedin'] as const) {
      const account = await feedAccount(t, platform)
      const reply = {
        inReplyTo: '1',
        thread: { url: 'https://x.com/a/status/1', title: null, text: '', postedAt: null, author: null, reach: null, community: null },
      }
      expect(whyNoSubmit(account, reply)).toBe('Stepradar posts only on Reddit, through its extension: post this one yourself.')
    }
  })
})

describe('an account’s own searches', () => {
  it('asks its own searches after the sponsor’s name once it keeps some, and the profile’s again once they are taken back', async () => {
    const t = setup()
    const account = await feedAccount(t, 'linkedin')
    const own = [
      '"client intake" AND (recommend OR "looking for") NOT hiring',
      '  "what do you use"  for intake ',
      '"What do you use" for intake',
    ]
    expect(await t.mutation(api.private.accounts.setSearches, { accountId: account._id, searches: own })).toBe(2)
    const kept = await t.run(async (ctx) => ctx.db.get(account._id))
    if (kept === null) throw new Error('account vanished')
    expect(kept.searches).toEqual(['"client intake" AND (recommend OR "looking for") NOT hiring', '"what do you use" for intake'])

    await t.run(async (ctx) => askToListen(ctx, kept, Date.now()))
    const ask = await t.run(async (ctx) => (await ctx.db.query('requests').first())?.ask)
    if (ask?.kind !== 'search_linkedin') throw new Error('the sweep searched nothing')
    expect(ask.queries).toEqual(['Formstep', ...(kept.searches ?? [])])
    const page = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(page?.asked.map((asked) => asked.query)).toEqual(ask.queries)

    await t.mutation(api.private.accounts.searchByProfile, { accountId: account._id })
    const back = await t.query(api.private.accounts.get, { accountId: account._id })
    expect(back?.account.searches).toBeUndefined()
    expect(back?.asked.map((asked) => asked.query)).toEqual(profileSearchQueries('Formstep', PROFILE).map((query) => query.q))
  })

  it('refuses searches past their limits, and any on a forum, whose reader searches by the profile', async () => {
    const t = setup()
    const account = await feedAccount(t, 'x')
    const many = Array.from({ length: 51 }, (_, index) => `search ${index}`)
    await expect(t.mutation(api.private.accounts.setSearches, { accountId: account._id, searches: many })).rejects.toThrow(
      'Keep to 50 searches.'
    )
    const forum = await t.run(async (ctx) =>
      insertAccount(ctx, {
        platform: 'forum',
        handle: 'ada',
        forum: { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' },
      })
    )
    await expect(t.mutation(api.private.accounts.setSearches, { accountId: forum._id, searches: ['intake'] })).rejects.toThrow(
      'A forum account searches by your product’s competitors and search terms'
    )
  })

  it('proposes searches for the account’s site from the product, and stores nothing', async () => {
    const t = setup()
    const account = await feedAccount(t, 'x')
    const proposal = await t.action(api.private.accounts.proposeSearches, { accountId: account._id })
    expect(proposal.searches).toEqual(['"alternative to Tally"', '"intake forms" recommend'])
    expect((await t.run(async (ctx) => ctx.db.get(account._id)))?.searches).toBeUndefined()
  })
})
