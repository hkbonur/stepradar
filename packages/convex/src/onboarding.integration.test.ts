import { DEFAULT_FORMATS, emptySponsorProfile, type AccountIdentity, type AccountProposal } from '@stepradar/shared'
import type { FunctionArgs } from 'convex/server'
import { ConvexError } from 'convex/values'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import { addDays, dayKey, weekStart } from './core/dates'
import { noReadableCommunity } from './core/planner'
import { insertAccount } from '../test/fixtures'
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
type CreateArgs = FunctionArgs<typeof api.private.onboarding.create>

const PRODUCT = {
  sponsorName: 'Ledgerly',
  sponsorUrl: 'https://app.ledgerly.example',
  sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
  sponsorProfile: emptySponsorProfile(),
  appUrl: 'http://localhost:3300/',
}

function createArgs(identity: AccountIdentity, proposal: AccountProposal): CreateArgs {
  return { ...identity, ...proposal, ...DEFAULT_FORMATS[identity.platform], sponsorDial: 0.3, timezone: TIMEZONE }
}

/** A backend past the first-run setup: the product is named, no account yet. */
async function withProduct(): Promise<Test> {
  const t = setup()
  await t.mutation(api.private.workspace.create, PRODUCT)
  return t
}

async function roster(t: Test) {
  const start = await t.query(api.private.onboarding.start, {})
  if (start === null) throw new Error('no workspace')
  return start.roster
}

async function proposeAndCreate(t: Test, identity: AccountIdentity) {
  const proposal = await t.action(api.private.onboarding.propose, identity)
  const accountId = await t.mutation(api.private.onboarding.create, createArgs(identity, proposal))
  return { proposal, accountId }
}

describe('first-run setup', () => {
  it('has no workspace until the operator names the product, then keeps it with the studio origin for links', async () => {
    const t = setup()
    expect(await t.query(api.private.workspace.get, {})).toBeNull()
    expect(await t.query(api.private.onboarding.start, {})).toBeNull()
    await expect(t.action(api.private.onboarding.propose, NORA)).rejects.toThrow('Set up your product first')

    await t.mutation(api.private.workspace.create, PRODUCT)
    expect(await t.query(api.private.workspace.get, {})).toMatchObject({
      name: 'Ledgerly',
      sponsorName: 'Ledgerly',
      sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
      appUrl: 'http://localhost:3300',
    })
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

describe('onboarding', () => {
  it('builds an account once the product is set up, and plans no post until the operator asks', async () => {
    const t = await withProduct()
    expect(await roster(t)).toEqual([])

    const { proposal, accountId } = await proposeAndCreate(t, NORA)
    // The writer proposes how the account sounds; the operator named it.
    expect(proposal.pillars).toHaveLength(3)
    expect(proposal.bible).toContain('Nora talks to freelance designers')

    await t.finishAllScheduledFunctions(() => {})
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({
      name: 'Nora',
      handle: 'nora_notion',
      audience: 'freelance designers',
      sponsorRampPosts: 10,
      ...DEFAULT_FORMATS.x,
    })
    // No post is planned on its own (ADR 0006): the week is planned when the operator asks, from today on.
    expect(page?.posts).toEqual([])
    await t.mutation(api.private.accounts.planWeek, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    const today = dayKey(Date.now(), TIMEZONE)
    const posts = (await t.query(api.private.accounts.get, { accountId }))?.posts ?? []
    expect(posts.length).toBeGreaterThan(0)
    expect(posts.every((post) => post.plannedFor >= today && post.plannedFor <= addDays(weekStart(today), 6))).toBe(true)
  })

  it('deletes an account with everything kept of it, page by page, and leaves the others', async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const other = await t.run((ctx) => insertAccount(ctx, { handle: 'kept' }))
    await t.mutation(api.private.accounts.planWeek, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    await t.run(async (ctx) => {
      for (let index = 0; index < 450; index += 1) {
        await ctx.db.insert('signals', {
          accountId,
          source: 'search',
          externalId: `term ${index}`,
          title: `term ${index}`,
          url: 'https://example.com',
          summary: '',
          score: 1,
          topics: [],
          status: 'new',
          foundAt: Date.now(),
          mock: true,
        })
      }
    })
    await t.mutation(api.private.accounts.remove, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    const left = await t.run(async (ctx) => ({
      account: await ctx.db.get(accountId),
      posts: (await ctx.db.query('posts').collect()).filter((row) => row.accountId === accountId).length,
      signals: (await ctx.db.query('signals').collect()).filter((row) => row.accountId === accountId).length,
      checklist: (await ctx.db.query('checklistItems').collect()).filter((row) => row.accountId === accountId).length,
      jobs: (await ctx.db.query('jobs').collect()).filter((row) => row.accountId === accountId).length,
      other: await ctx.db.get(other._id),
    }))
    expect(left).toMatchObject({ account: null, posts: 0, signals: 0, checklist: 0, jobs: 0 })
    expect(left.other).not.toBeNull()
    await expect(t.mutation(api.private.accounts.remove, { accountId })).rejects.toThrow('This account is already deleted.')
  })

  it('adds an account on another platform, its handle there the same, and refuses a handle taken on its platform or that it does not allow', async () => {
    const t = await withProduct()
    await proposeAndCreate(t, NORA)
    // On X a handle has no case, so Nora_Notion is the account the roster has.
    await expect(t.action(api.private.onboarding.propose, { ...NORA, handle: 'Nora_Notion' })).rejects.toThrow(
      'The X handle Nora_Notion is taken.'
    )
    const hackerNews: AccountIdentity = { ...NORA, platform: 'hackernews', handle: 'Nora_Notion' }
    const proposal = await t.action(api.private.onboarding.propose, hackerNews)
    await expect(t.mutation(api.private.onboarding.create, createArgs({ ...NORA, handle: 'NORA_NOTION' }, proposal))).rejects.toThrow(
      'The X handle NORA_NOTION is taken.'
    )
    await expect(t.action(api.private.onboarding.propose, { ...NORA, handle: 'nora.notion' })).rejects.toThrow(
      'X handles are 1 to 15 letters, digits or underscores.'
    )

    // The same handle on Hacker News is another account, and Hacker News reads a username as it is spelled, so it keeps its case.
    const accountId = await t.mutation(api.private.onboarding.create, createArgs(hackerNews, proposal))
    const page = await t.query(api.private.accounts.get, { accountId })
    expect(page?.account).toMatchObject({ handle: 'Nora_Notion', ...DEFAULT_FORMATS.hackernews })
    expect((await roster(t)).map((account) => [account.platform, account.handle])).toEqual([
      ['x', 'nora_notion'],
      ['hackernews', 'Nora_Notion'],
    ])
  })

  it('finds the forum at the address the operator gives, and takes a username once per forum', async () => {
    const t = await withProduct()
    // In mock mode every forum is a Discourse forum named by its host.
    const forum = await t.action(api.private.onboarding.checkForum, { address: 'https://community.n8n.io/t/webhook-retries/296315' })
    expect(forum).toEqual({ origin: 'https://community.n8n.io', name: 'community.n8n.io', software: 'discourse' })
    await expect(t.action(api.private.onboarding.checkForum, { address: 'http://community.n8n.io' })).rejects.toThrow(
      'Stepradar reads a forum over https only.'
    )
    const onN8n: AccountIdentity = { ...NORA, platform: 'forum', forum, handle: 'Nora Notes' }
    await proposeAndCreate(t, onN8n)
    await expect(t.action(api.private.onboarding.propose, { ...onN8n, handle: 'nora notes' })).rejects.toThrow(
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
    await expect(t.action(api.private.onboarding.propose, { ...NORA, platform: 'forum' })).rejects.toThrow(
      'Give the forum’s address, and Stepradar finds the forum there.'
    )
    await expect(t.action(api.private.onboarding.propose, { ...NORA, forum })).rejects.toThrow('a x account has a forum')
  })

  it('quotes a new bio in the open item that asks to put it on the profile', async () => {
    const t = await withProduct()
    const { accountId } = await proposeAndCreate(t, NORA)
    const account = await t.run((ctx) => ctx.db.get(accountId))
    if (!account) throw new Error('the account was not made')
    const { name, niche, audience, tone, bible, affiliationLine, pillars, publishHour, cadence, sponsorDial, sponsorRampPosts, timezone } =
      account
    const settings = {
      name,
      niche,
      audience,
      tone,
      bible,
      affiliationLine,
      pillars,
      publishHour,
      cadence,
      sponsorDial,
      sponsorRampPosts,
      timezone,
    }
    await t.mutation(api.private.accounts.update, { accountId, ...settings, bio: 'Help for Notion builders with client portals.' })
    const [item] = (await t.query(api.private.checklist.list, {})).filter((row) => row.title.startsWith('Put the bio'))
    expect(item?.why).toContain('Its bio: "Help for Notion builders with client portals." Its link')
  })

  it("opens a new account's first checklist items: its bio for its profile, and its voice where its posts can come in, done once learned", async () => {
    const t = await withProduct()
    const { proposal, accountId } = await proposeAndCreate(t, NORA)
    const openItems = async () =>
      (await t.query(api.private.checklist.list, {}))
        .filter((item) => item.accountId === accountId && item.status === 'open')
        .map(({ title, why, action }) => ({ title, why, action }))
    expect(await openItems()).toEqual([
      {
        title: 'Put the bio and its link on the profile of @nora_notion',
        why: expect.stringMatching(
          new RegExp(
            `^People who read a reply or a post open the profile next\\. Its bio: "${proposal.bio}" Its link, so the visits the profile brings count for the account: http://localhost:3300/go/[a-z0-9]+$`
          )
        ),
        action: { kind: 'visit', url: 'https://x.com/settings/profile' },
      },
      {
        title: 'Teach the writer the voice of @nora_notion',
        why: "Until the analyst learns it from at least 10 of the account's own posts, the writer writes in English in the account's tone. Bring its posts in on the voice page, then learn the voice.",
        action: { kind: 'learn_voice' },
      },
    ])
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.history.importHistory, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.history.learnVoice, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    expect((await openItems()).map((item) => item.title)).toEqual(['Put the bio and its link on the profile of @nora_notion'])
    // Clear history takes the voice with the posts, so the checklist asks for it again.
    await t.mutation(api.private.history.clearHistory, { accountId })
    await t.finishAllScheduledFunctions(() => {})
    expect((await openItems()).map((item) => item.title)).toEqual([
      'Teach the writer the voice of @nora_notion',
      'Put the bio and its link on the profile of @nora_notion',
    ])

    // A forum Stepradar cannot read: its posts never come in, and its profile page is not known.
    const zapier = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const }
    const onZapier = await proposeAndCreate(t, { ...NORA, platform: 'forum', forum: zapier, handle: 'Nora Notes' })
    const zapierItems = (await t.query(api.private.checklist.list, {})).filter((item) => item.accountId === onZapier.accountId)
    expect(zapierItems.map(({ title, action }) => ({ title, action }))).toEqual([
      { title: 'Put the bio and its link on the profile of @Nora Notes on Zapier Community', action: undefined },
    ])
    // Nor are its categories read, so it plans no post, ever, and says so.
    expect(await t.query(api.private.accounts.get, { accountId: onZapier.accountId })).toMatchObject({
      posts: [],
      planWaits: noReadableCommunity('Zapier Community'),
    })
  })

  it('says which key is missing in real mode before the writer proposes, in words the studio shows', async () => {
    const t = await withProduct()
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const proposing = t.action(api.private.onboarding.propose, NORA)
    await expect(proposing).rejects.toBeInstanceOf(ConvexError)
    await expect(proposing).rejects.toThrow('The Anthropic API key is not set. Add it on the Providers page.')
  })

  it('refuses a proposal without a niche or with too few pillars', async () => {
    const t = await withProduct()
    await expect(t.action(api.private.onboarding.propose, { ...NORA, niche: ' ' })).rejects.toThrow(
      'Say what the account is about: its niche.'
    )
    const proposal = await t.action(api.private.onboarding.propose, NORA)
    const base = createArgs(NORA, proposal)
    await expect(t.mutation(api.private.onboarding.create, { ...base, pillars: ['Formulas'] })).rejects.toThrow(
      'Give 3 to 5 content pillars, comma separated.'
    )
    await expect(t.mutation(api.private.onboarding.create, { ...base, sponsorDial: 2 })).rejects.toThrow(
      'The sponsor dial is between 0 and 1.'
    )
    expect(await roster(t)).toEqual([])
  })
})
