import { profileSearchQueries, type SponsorProfile } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import { api } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { askToListen } from './core/listening'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const PROFILE: SponsorProfile = { competitors: ['Tally'], searchTerms: ['intake forms'] }

/** A Reddit account, its workspace with a profile to search by. */
async function redditAccount(t: ReturnType<typeof setup>): Promise<Doc<'accounts'>> {
  return t.run(async (ctx) => {
    const inserted = await insertAccount(ctx, { platform: 'reddit' })
    await ctx.db.patch(inserted.workspaceId, { sponsorProfile: PROFILE })
    const account = await ctx.db.get(inserted._id)
    if (account === null) throw new Error('account vanished')
    return account
  })
}

describe('an account’s own searches', () => {
  it('asks its own searches after the sponsor’s name once it keeps some, and the profile’s again once they are taken back', async () => {
    const t = setup()
    const account = await redditAccount(t)
    const own = ['"client intake" OR "intake software"', '  "what do you use"  for intake ', '"What do you use" for intake']
    expect(await t.mutation(api.private.accounts.setSearches, { accountId: account._id, searches: own })).toBe(2)
    const kept = await t.run(async (ctx) => ctx.db.get(account._id))
    if (kept === null) throw new Error('account vanished')
    expect(kept.searches).toEqual(['"client intake" OR "intake software"', '"what do you use" for intake'])

    await t.run(async (ctx) => askToListen(ctx, kept, Date.now()))
    const ask = await t.run(async (ctx) => (await ctx.db.query('requests').first())?.ask)
    if (ask?.kind !== 'search_reddit') throw new Error('the sweep searched nothing')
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
    const account = await redditAccount(t)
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
    const account = await redditAccount(t)
    const proposal = await t.action(api.private.accounts.proposeSearches, { accountId: account._id })
    expect(proposal.searches).toEqual(['"alternative to Tally"', '"intake forms" recommend'])
    expect((await t.run(async (ctx) => ctx.db.get(account._id)))?.searches).toBeUndefined()
  })
})
