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
    expect(page?.searches).toEqual([
      { query: '"Tally alternative"', count: { read: 1, kept: 1 } },
      { query: '"intake forms"', count: { read: 1, kept: 0 } },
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
