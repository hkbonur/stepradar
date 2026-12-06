import { STEPRADAR_PROTOCOL } from '@stepradar/shared'
import { REPLIES_PER_DAY_DEFAULT, emptySponsorProfile, type AccountIdentity, type AccountProposal } from '@stepradar/shared'
import type { FunctionArgs } from 'convex/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import { storeCommunityRules } from './core/communities'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

/** The operator's own Reddit account, as the setup names it. */
const NORA: AccountIdentity = { platform: 'reddit', handle: 'nora_notion' }

type Test = ReturnType<typeof setup>
type CreateArgs = FunctionArgs<typeof api.private.accountSetup.create>

const PRODUCT = {
  sponsorName: 'Ledgerly',
  sponsorUrl: 'https://app.ledgerly.example',
  sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
  sponsorProfile: emptySponsorProfile(),
}

/** What the first-run setup sends: the product, and the timezone of the operator's computer. */
const FIRST_RUN = { ...PRODUCT, timezone: 'Europe/Oslo' }

function createArgs(identity: AccountIdentity, proposal: AccountProposal): CreateArgs {
  return { ...identity, ...proposal, repliesPerDay: REPLIES_PER_DAY_DEFAULT }
}

/** A backend past the first-run setup: the product is named, no account yet. */
async function withProduct(): Promise<Test> {
  const t = setup()
  await t.mutation(api.private.workspace.create, FIRST_RUN)
  return t
}

async function roster(t: Test) {
  return t.query(api.private.accounts.list, {})
}

async function proposeAndCreate(t: Test, identity: AccountIdentity) {
  const proposal = await t.action(api.private.accountSetup.propose, identity)
  const accountId = await t.mutation(api.private.accountSetup.create, createArgs(identity, proposal))
  return { proposal, accountId }
}

describe('first-run setup', () => {
  it('has no workspace until the operator names the product, then keeps it with the timezone of the operator’s computer', async () => {
    const t = setup()
    expect(await t.query(api.private.workspace.get, {})).toBeNull()
    expect(await t.query(api.private.setup.progress, { now: Date.now() })).toMatchObject({ product: false, account: null })
    await expect(t.action(api.private.accountSetup.propose, NORA)).rejects.toThrow('Set up your product first')

    await t.mutation(api.private.workspace.create, FIRST_RUN)
    expect(await t.query(api.private.workspace.get, {})).toMatchObject({
      sponsorName: 'Ledgerly',
      sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
      timezone: 'Europe/Oslo',
    })
    expect(await t.query(api.private.workspace.protocol, {})).toBe(STEPRADAR_PROTOCOL)
    expect(await roster(t)).toEqual([])
    await expect(t.mutation(api.private.workspace.create, FIRST_RUN)).rejects.toThrow('Your product is already set up.')
  })

  it('refuses a product without a name, a website or a pitch, with the words the studio shows', async () => {
    const t = setup()
    await expect(t.mutation(api.private.workspace.create, { ...FIRST_RUN, sponsorName: ' ' })).rejects.toThrow('Name the product.')
    await expect(t.mutation(api.private.workspace.create, { ...FIRST_RUN, sponsorUrl: 'ledgerly' })).rejects.toThrow(
      'The website must be a full address'
    )
    await expect(t.mutation(api.private.workspace.create, { ...FIRST_RUN, sponsorPitch: 'Books.' })).rejects.toThrow(
      'Say what the product does'
    )
    expect(await t.query(api.private.workspace.get, {})).toBeNull()
  })

  it("keeps the product's profile tidied, and refuses one past its limits or that names the product as its own competitor", async () => {
    const t = setup()
    const sponsorProfile = { competitors: [' Xero ', 'xero', ''], searchTerms: ['receipt scanner'] }
    await expect(
      t.mutation(api.private.workspace.create, { ...FIRST_RUN, sponsorProfile: { ...sponsorProfile, competitors: ['ledgerly'] } })
    ).rejects.toThrow('A competitor is another product: take Ledgerly out.')
    await t.mutation(api.private.workspace.create, { ...FIRST_RUN, sponsorProfile })
    expect((await t.query(api.private.workspace.get, {}))?.sponsorProfile).toEqual({
      competitors: ['Xero'],
      searchTerms: ['receipt scanner'],
    })
  })

  it('proposes a profile for the product the setup names, before any workspace exists, and stores nothing', async () => {
    const t = setup()
    const { sponsorName, sponsorUrl, sponsorPitch } = PRODUCT
    await expect(t.action(api.private.workspace.proposeProfile, { sponsorName, sponsorUrl, sponsorPitch: 'Books.' })).rejects.toThrow(
      'Say what the product does'
    )
    const proposal = await t.action(api.private.workspace.proposeProfile, { sponsorName, sponsorUrl, sponsorPitch })
    expect(proposal.site).toEqual({ read: true })
    expect(proposal.profile.searchTerms).toEqual(['bookkeeping', 'categorises', 'every'])
    expect(await t.query(api.private.workspace.get, {})).toBeNull()
  })

  it('changes the product in place', async () => {
    const t = await withProduct()
    await t.mutation(api.private.workspace.update, { ...PRODUCT, sponsorUrl: 'https://ledgerly.example/app' })
    expect(await t.query(api.private.workspace.get, {})).toMatchObject({ sponsorUrl: 'https://ledgerly.example/app' })
  })

  it("follows the timezone of the operator's computer, and refuses one no browser reports", async () => {
    const t = await withProduct()
    await t.mutation(api.private.workspace.setTimezone, { timezone: 'America/Los_Angeles' })
    expect(await t.query(api.private.workspace.get, {})).toMatchObject({ timezone: 'America/Los_Angeles' })
    await expect(t.mutation(api.private.workspace.setTimezone, { timezone: 'Mars/Olympus' })).rejects.toMatchObject({
      data: expect.stringContaining('Mars/Olympus is no timezone'),
    })
  })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('account setup', () => {
  it('builds an account once the product is set up, with the reply budget it was given', async () => {
    const t = await withProduct()
    expect(await roster(t)).toEqual([])

    const { proposal, accountId } = await proposeAndCreate(t, NORA)
    // The writer proposes the niche and the tone from the product; the operator named the handle.
    expect(proposal.niche).toBe('Bookkeeping questions, for the people who ask them on Reddit')
    expect(proposal.tone).toContain('u/nora_notion talks to readers as "you"')

    await t.finishAllScheduledFunctions(() => {})
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({
      handle: 'nora_notion',
      niche: proposal.niche,
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
    })
    // Nothing is queued for a new account until a cron or the operator asks.
    expect(page?.working).toBe(false)
  })

  it("saves one field of an account's profile at a time, checked as the setup checks it, and lists where it listens", async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    await t.mutation(api.private.accounts.update, { accountId, niche: '  Freelance bookkeeping  ' })
    await t.mutation(api.private.accounts.update, { accountId, repliesPerDay: 3 })
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({ niche: 'Freelance bookkeeping', repliesPerDay: 3 })
    await expect(t.mutation(api.private.accounts.update, { accountId, tone: ' ' })).rejects.toThrow('its tone')
    await expect(t.mutation(api.private.accounts.update, { accountId, affiliationLine: 'I like it.' })).rejects.toThrow('names it')

    expect(await t.mutation(api.private.accounts.setListensIn, { accountId, communities: ['r/n8n', 'N8N', 'nocode'] })).toBe(2)
    await t.run((ctx) =>
      storeCommunityRules(ctx, accountId, { name: 'n8n', rulesText: 'Be kind.', selfPromotion: 'allowed', reason: 'It says so.' }, 1)
    )
    expect((await t.query(api.private.accounts.get, { accountId }))?.communities).toEqual([
      {
        name: 'n8n',
        rules: { kind: 'read', at: 1, selfPromotion: 'allowed', reason: 'It says so.', text: 'Be kind.' },
        heard: { read: 0, kept: 0 },
      },
      { name: 'nocode', rules: { kind: 'unread' }, heard: { read: 0, kept: 0 } },
    ])
  })

  it('deletes an account with everything kept of it, page by page, and leaves the others', async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const other = await t.run((ctx) => insertAccount(ctx, { handle: 'kept' }))
    await t.mutation(api.private.replies.listenNow, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    await t.run(async (ctx) => {
      for (let index = 0; index < 450; index += 1) {
        await ctx.db.insert('memories', { accountId, kind: 'fact', text: `Fact ${index}.`, createdAt: Date.now() })
      }
      const thread = {
        url: 'https://www.reddit.com/r/n8n/comments/abc1/',
        title: null,
        text: 'hi',
        postedAt: null,
        author: null,
        reach: null,
        community: null,
      }
      await ctx.db.insert('droppedThreads', {
        accountId,
        externalId: 't3_abc1',
        thread,
        fit: HEARD_FIT,
        reason: 'no customer',
        droppedAt: Date.now(),
        keepUntil: Date.now() + 86_400_000,
        mock: true,
      })
      await ctx.db.insert('requests', {
        accountId,
        ask: { kind: 'read_subreddit', subreddit: 'n8n', since: 0, limit: 10, known: [], rules: true },
        status: { kind: 'queued' },
        createdAt: Date.now(),
      })
      await ctx.db.insert('listenCounts', { accountId, day: 0, place: { kind: 'search', query: 'intake' }, read: 3, kept: 1 })
    })
    await t.mutation(api.private.accounts.remove, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    const left = await t.run(async (ctx) => ({
      account: await ctx.db.get(accountId),
      replies: (await ctx.db.query('replies').collect()).filter((row) => row.accountId === accountId).length,
      memories: (await ctx.db.query('memories').collect()).filter((row) => row.accountId === accountId).length,
      jobs: (await ctx.db.query('jobs').collect()).filter((row) => row.accountId === accountId).length,
      dropped: (await ctx.db.query('droppedThreads').collect()).filter((row) => row.accountId === accountId).length,
      requests: (await ctx.db.query('requests').collect()).filter((row) => row.accountId === accountId).length,
      counts: (await ctx.db.query('listenCounts').collect()).filter((row) => row.accountId === accountId).length,
      other: await ctx.db.get(other._id),
    }))
    expect(left).toMatchObject({ account: null, replies: 0, memories: 0, jobs: 0, dropped: 0, requests: 0, counts: 0 })
    expect(left.other).not.toBeNull()
    await expect(t.mutation(api.private.accounts.remove, { accountId })).rejects.toThrow('This account is already deleted.')
  })

  it('adds an account on another platform, its handle there the same, and refuses a handle taken on its platform or that it does not allow', async () => {
    const t = await withProduct()
    await proposeAndCreate(t, NORA)
    // On Reddit a handle has no case, so Nora_Notion is the account the roster has.
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, handle: 'Nora_Notion' })).rejects.toThrow(
      'The Reddit handle Nora_Notion is taken.'
    )
    const forum = await t.action(api.private.accountSetup.checkForum, { address: 'https://community.n8n.io' })
    const onN8n: AccountIdentity = { ...NORA, platform: 'forum', forum, handle: 'Nora_Notion' }
    const proposal = await t.action(api.private.accountSetup.propose, onN8n)
    await expect(t.mutation(api.private.accountSetup.create, createArgs({ ...NORA, handle: 'NORA_NOTION' }, proposal))).rejects.toThrow(
      'The Reddit handle NORA_NOTION is taken.'
    )
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, handle: 'no' })).rejects.toThrow(
      'Reddit handles are 3 to 20 letters, digits, dashes or underscores.'
    )

    // The same handle on a forum is another account, and keeps its case.
    const accountId = await t.mutation(api.private.accountSetup.create, createArgs(onN8n, proposal))
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({ handle: 'Nora_Notion', platform: 'forum' })
    expect((await roster(t)).map((account) => [account.platform, account.handle])).toEqual([
      ['reddit', 'nora_notion'],
      ['forum', 'Nora_Notion'],
    ])
  })

  it('finds the forum at the address the operator gives, and takes a username once per forum', async () => {
    const t = await withProduct()
    // In mock mode every forum is a Discourse forum named by its host.
    const forum = await t.action(api.private.accountSetup.checkForum, { address: 'https://community.n8n.io/t/webhook-retries/296315' })
    expect(forum).toEqual({ origin: 'https://community.n8n.io', name: 'community.n8n.io', software: 'discourse' })
    await expect(t.action(api.private.accountSetup.checkForum, { address: 'http://community.n8n.io' })).rejects.toThrow(
      'Stepradar reads a forum over https only.'
    )
    const onN8n: AccountIdentity = { ...NORA, platform: 'forum', forum, handle: 'Nora Notes' }
    await proposeAndCreate(t, onN8n)
    await expect(t.action(api.private.accountSetup.propose, { ...onN8n, handle: 'nora notes' })).rejects.toThrow(
      'The community.n8n.io handle nora notes is taken.'
    )
    // The same username on another forum is another account.
    const zapier = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const }
    await proposeAndCreate(t, { ...onN8n, forum: zapier })
    expect((await roster(t)).map((account) => [account.platform, account.handle, account.forum?.origin ?? null])).toEqual([
      ['forum', 'Nora Notes', 'https://community.n8n.io'],
      ['forum', 'Nora Notes', 'https://community.zapier.com'],
    ])
    // A forum account names its forum, and no other account has one.
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, platform: 'forum' })).rejects.toThrow(
      'Give the forum’s address, and Stepradar finds the forum there.'
    )
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, forum })).rejects.toThrow('a Reddit account has a forum')
  })

  it('saves a new niche, and refuses a budget past its range', async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const account = await t.run((ctx) => ctx.db.get(accountId))
    if (!account) throw new Error('the account was not made')
    const { niche, tone, affiliationLine, repliesPerDay } = account
    const settings = { niche, tone, affiliationLine, repliesPerDay }
    await t.mutation(api.private.accounts.update, { accountId, ...settings, niche: 'Notion for freelancers, for designers' })
    expect((await t.run((ctx) => ctx.db.get(accountId)))?.niche).toBe('Notion for freelancers, for designers')
    await expect(t.mutation(api.private.accounts.update, { accountId, ...settings, repliesPerDay: 21 })).rejects.toThrow(
      'Replies per day is 0 to 20.'
    )
  })

  it('refuses an account without a niche or a tone', async () => {
    const t = await withProduct()
    const proposal = await t.action(api.private.accountSetup.propose, NORA)
    const base = createArgs(NORA, proposal)
    await expect(t.mutation(api.private.accountSetup.create, { ...base, niche: ' ' })).rejects.toThrow(
      'Say what the account talks about and who it talks to: its niche.'
    )
    await expect(t.mutation(api.private.accountSetup.create, { ...base, tone: '' })).rejects.toThrow(
      'Say who the account is and how it speaks: its tone.'
    )
    expect(await roster(t)).toEqual([])
  })

  it('reads an address that names no account as none, rather than failing', async () => {
    const t = await withProduct()
    expect(await t.query(api.private.accounts.get, { accountId: 'not-an-account' })).toBeNull()
  })
})
