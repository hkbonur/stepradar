import { STEPRADAR_PROTOCOL } from '@stepradar/shared'
import { REPLIES_PER_DAY_DEFAULT, emptySponsorProfile, type AccountIdentity, type AccountProposal } from '@stepradar/shared'
import type { FunctionArgs } from 'convex/server'
import { ConvexError } from 'convex/values'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const TIMEZONE = 'Europe/Oslo'

/** The operator's own X account, as the setup names it. */
const NORA: AccountIdentity = {
  platform: 'x',
  handle: 'nora_notion',
  name: 'Nora',
  niche: 'Notion for freelancers',
  audience: 'freelance designers',
}

type Test = ReturnType<typeof setup>
type CreateArgs = FunctionArgs<typeof api.private.accountSetup.create>

const PRODUCT = {
  sponsorName: 'Ledgerly',
  sponsorUrl: 'https://app.ledgerly.example',
  sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
  sponsorProfile: emptySponsorProfile(),
  appUrl: 'http://localhost:3300/',
}

function createArgs(identity: AccountIdentity, proposal: AccountProposal): CreateArgs {
  return { ...identity, ...proposal, repliesPerDay: REPLIES_PER_DAY_DEFAULT, sponsorDial: 0.3, timezone: TIMEZONE }
}

/** A backend past the first-run setup: the product is named, no account yet. */
async function withProduct(): Promise<Test> {
  const t = setup()
  await t.mutation(api.private.workspace.create, PRODUCT)
  return t
}

async function roster(t: Test) {
  const start = await t.query(api.private.accountSetup.start, {})
  if (start === null) throw new Error('no workspace')
  return start.roster
}

async function proposeAndCreate(t: Test, identity: AccountIdentity) {
  const proposal = await t.action(api.private.accountSetup.propose, identity)
  const accountId = await t.mutation(api.private.accountSetup.create, createArgs(identity, proposal))
  return { proposal, accountId }
}

describe('first-run setup', () => {
  it('has no workspace until the operator names the product, then keeps it with the studio origin for links', async () => {
    const t = setup()
    expect(await t.query(api.private.workspace.get, {})).toBeNull()
    expect(await t.query(api.private.accountSetup.start, {})).toBeNull()
    await expect(t.action(api.private.accountSetup.propose, NORA)).rejects.toThrow('Set up your product first')

    await t.mutation(api.private.workspace.create, PRODUCT)
    expect(await t.query(api.private.workspace.get, {})).toMatchObject({
      name: 'Ledgerly',
      sponsorName: 'Ledgerly',
      sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
      appUrl: 'http://localhost:3300',
      // A new install answers on the operator's Claude session (ADR 0009).
      languageModel: 'session',
    })
    expect(await t.query(api.private.workspace.protocol, {})).toBe(STEPRADAR_PROTOCOL)
    expect(await roster(t)).toEqual([])
    await expect(t.mutation(api.private.workspace.create, PRODUCT)).rejects.toThrow('Your product is already set up.')
  })

  it('refuses a product without a name, a website or a pitch, with the words the studio shows', async () => {
    const t = setup()
    await expect(t.mutation(api.private.workspace.create, { ...PRODUCT, sponsorName: ' ' })).rejects.toThrow('Name the product.')
    await expect(t.mutation(api.private.workspace.create, { ...PRODUCT, sponsorUrl: 'ledgerly' })).rejects.toThrow(
      'The website must be a full address'
    )
    await expect(t.mutation(api.private.workspace.create, { ...PRODUCT, sponsorPitch: 'Books.' })).rejects.toThrow(
      'Say what the product does'
    )
    expect(await t.query(api.private.workspace.get, {})).toBeNull()
  })

  it("keeps the product's profile tidied, and refuses one past its limits or that names the product as its own competitor", async () => {
    const t = setup()
    const sponsorProfile = { competitors: [' Xero ', 'xero', ''], searchTerms: ['receipt scanner'] }
    await expect(
      t.mutation(api.private.workspace.create, { ...PRODUCT, sponsorProfile: { ...sponsorProfile, competitors: ['ledgerly'] } })
    ).rejects.toThrow('A competitor is another product: take Ledgerly out.')
    await t.mutation(api.private.workspace.create, { ...PRODUCT, sponsorProfile })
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
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('account setup', () => {
  it('builds an account once the product is set up, with the reply budget it was given', async () => {
    const t = await withProduct()
    expect(await roster(t)).toEqual([])

    const { proposal, accountId } = await proposeAndCreate(t, NORA)
    // The writer proposes how the account sounds; the operator named it.
    expect(proposal.bible).toContain('Nora talks to freelance designers')

    await t.finishAllScheduledFunctions(() => {})
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({
      name: 'Nora',
      handle: 'nora_notion',
      audience: 'freelance designers',
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
    })
    // Nothing is queued for a new account until a cron or the operator asks.
    expect(page?.jobs).toEqual([])
  })

  it('deletes an account with everything kept of it, page by page, and leaves the others', async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const other = await t.run((ctx) => insertAccount(ctx, { handle: 'kept' }))
    await t.mutation(api.private.replies.listenNow, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    await t.run(async (ctx) => {
      for (let index = 0; index < 450; index += 1) {
        await ctx.db.insert('memories', { accountId, kind: 'fact', text: `Fact ${index}.`, status: 'active', createdAt: Date.now() })
      }
      const thread = {
        url: 'https://x.com/dana/status/1',
        title: null,
        text: 'hi',
        postedAt: null,
        author: null,
        reach: null,
        community: null,
      }
      await ctx.db.insert('droppedThreads', {
        accountId,
        externalId: '1',
        origin: 'search',
        thread,
        fit: HEARD_FIT,
        reason: 'no customer',
        snippet: false,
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
    })
    await t.mutation(api.private.accounts.remove, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    const left = await t.run(async (ctx) => ({
      account: await ctx.db.get(accountId),
      replies: (await ctx.db.query('replies').collect()).filter((row) => row.accountId === accountId).length,
      memories: (await ctx.db.query('memories').collect()).filter((row) => row.accountId === accountId).length,
      checklist: (await ctx.db.query('checklistItems').collect()).filter((row) => row.accountId === accountId).length,
      jobs: (await ctx.db.query('jobs').collect()).filter((row) => row.accountId === accountId).length,
      dropped: (await ctx.db.query('droppedThreads').collect()).filter((row) => row.accountId === accountId).length,
      requests: (await ctx.db.query('requests').collect()).filter((row) => row.accountId === accountId).length,
      other: await ctx.db.get(other._id),
    }))
    expect(left).toMatchObject({ account: null, replies: 0, memories: 0, checklist: 0, jobs: 0, dropped: 0, requests: 0 })
    expect(left.other).not.toBeNull()
    await expect(t.mutation(api.private.accounts.remove, { accountId })).rejects.toThrow('This account is already deleted.')
  })

  it('adds an account on another platform, its handle there the same, and refuses a handle taken on its platform or that it does not allow', async () => {
    const t = await withProduct()
    await proposeAndCreate(t, NORA)
    // On X a handle has no case, so Nora_Notion is the account the roster has.
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, handle: 'Nora_Notion' })).rejects.toThrow(
      'The X handle Nora_Notion is taken.'
    )
    const hackerNews: AccountIdentity = { ...NORA, platform: 'hackernews', handle: 'Nora_Notion' }
    const proposal = await t.action(api.private.accountSetup.propose, hackerNews)
    await expect(t.mutation(api.private.accountSetup.create, createArgs({ ...NORA, handle: 'NORA_NOTION' }, proposal))).rejects.toThrow(
      'The X handle NORA_NOTION is taken.'
    )
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, handle: 'nora.notion' })).rejects.toThrow(
      'X handles are 1 to 15 letters, digits or underscores.'
    )

    // The same handle on Hacker News is another account, and Hacker News reads a username as it is spelled, so it keeps its case.
    const accountId = await t.mutation(api.private.accountSetup.create, createArgs(hackerNews, proposal))
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({ handle: 'Nora_Notion', platform: 'hackernews' })
    expect((await roster(t)).map((account) => [account.platform, account.handle])).toEqual([
      ['x', 'nora_notion'],
      ['hackernews', 'Nora_Notion'],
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
    expect(
      (await roster(t)).map((account) => [account.platform, account.handle, 'forum' in account ? account.forum.origin : null])
    ).toEqual([
      ['forum', 'Nora Notes', 'https://community.n8n.io'],
      ['forum', 'Nora Notes', 'https://community.zapier.com'],
    ])
    // A forum account names its forum, and no other account has one.
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, platform: 'forum' })).rejects.toThrow(
      'Give the forum’s address, and Stepradar finds the forum there.'
    )
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, forum })).rejects.toThrow('a x account has a forum')
  })

  it('saves a new bio without asking for it on the checklist, and refuses a budget past its range', async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const account = await t.run((ctx) => ctx.db.get(accountId))
    if (!account) throw new Error('the account was not made')
    const { name, niche, audience, tone, bible, affiliationLine, sponsorDial, repliesPerDay, timezone } = account
    const settings = { name, niche, audience, tone, bible, affiliationLine, sponsorDial, repliesPerDay, timezone }
    await t.mutation(api.private.accounts.update, { accountId, ...settings, bio: 'Help for Notion builders with client portals.' })
    expect((await t.run((ctx) => ctx.db.get(accountId)))?.bio).toBe('Help for Notion builders with client portals.')
    await expect(t.mutation(api.private.accounts.update, { accountId, ...settings, bio: account.bio, repliesPerDay: 21 })).rejects.toThrow(
      'Replies per day is 0 to 20.'
    )
  })

  it("opens no checklist item for a new account's bio or voice: the bio is a hint on its profile, the voice is learned on its page", async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const openItems = async () => (await t.query(api.private.checklist.list, {})).filter((item) => item.status === 'open')
    expect(await openItems()).toEqual([])
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.history.importHistory, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.history.clearHistory, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    expect(await openItems()).toEqual([])
  })

  it('says which key is missing in real mode before the writer proposes, in words the studio shows', async () => {
    const t = await withProduct()
    await t.mutation(api.private.model.choose, { model: 'anthropic' })
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const proposing = t.action(api.private.accountSetup.propose, NORA)
    await expect(proposing).rejects.toBeInstanceOf(ConvexError)
    await expect(proposing).rejects.toThrow('The Anthropic API key is not set. Add it on the Providers page.')
  })

  it('refuses a proposal without a niche, and an account past its limits', async () => {
    const t = await withProduct()
    await expect(t.action(api.private.accountSetup.propose, { ...NORA, niche: ' ' })).rejects.toThrow(
      'Say what the account is about: its niche.'
    )
    const proposal = await t.action(api.private.accountSetup.propose, NORA)
    const base = createArgs(NORA, proposal)
    await expect(t.mutation(api.private.accountSetup.create, { ...base, sponsorDial: 2 })).rejects.toThrow(
      'The sponsor dial is between 0 and 1.'
    )
    expect(await roster(t)).toEqual([])
  })
})
