import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { instantAt } from './core/dates'
import { storeCommunityRules } from './core/communities'
import { droppedIds, storeDropped } from './core/dropped'
import { mockClassifier } from './providers/classifier/mock'
import type { ClassifyBrief } from './providers/classifier/types'
import { HEARD_FIT, N8N_FORUM, TIMEZONE, insertAccount } from '../test/fixtures'
import { repliesOf } from '../test/replies'
import { setup } from '../test/setup'

// A Reddit account hears the test listener's fuller sweeps (test/listener.ts); a forum account the mock forum's stories.
vi.mock('./providers/platforms/mock/search', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./providers/platforms/mock/search')>()
  const { testListener } = await import('../test/listener')
  return { mockSearch: (source: 'reddit' | 'forum') => (source === 'reddit' ? testListener : actual.mockSearch(source)) }
})

type Test = ReturnType<typeof setup>

const MORNING = instantAt('2026-10-14', 8, TIMEZONE)

beforeEach(() => {
  vi.useFakeTimers({ now: MORNING, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function listenNow(t: Test, account: Doc<'accounts'>): Promise<void> {
  await t.mutation(api.private.replies.listenNow, { accountId: account._id })
  await t.finishAllScheduledFunctions(() => {})
}

/** The classifier reads every post as `fit` says, and the posts of each read are counted. */
function classifierReading(fit: typeof HEARD_FIT) {
  const classify = mockClassifier.classify.bind(mockClassifier)
  const reads: ClassifyBrief['posts'][] = []
  vi.spyOn(mockClassifier, 'classify').mockImplementation(async (brief) => {
    reads.push(brief.posts)
    return (await classify(brief)).map((read) => ({ ...read, fit }))
  })
  return reads
}

const NO_CUSTOMER = { ...HEARD_FIT, relevant: false, reason: 'a beginner learning the basics' }

describe('dropped threads', () => {
  it('reads a found thread the classifier dropped once, lists it with why, and drafts it when the operator asks', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    const reads = classifierReading(NO_CUSTOMER)

    await listenNow(t, account)
    // A thread that names the sponsor is kept whatever the classifier read (ADR 0007); the rest are dropped.
    const namesSponsor = (post: { text: string }) => /formstep/i.test(post.text)
    const dropped = reads.flat().filter((post) => !namesSponsor(post))
    expect(dropped.length).toBeGreaterThan(0)
    const page = await t.query(api.private.replies.dropped, { accountId: account._id })
    expect(page).toHaveLength(dropped.length)
    for (const row of page ?? []) expect(row.reason).toBe('no customer: a beginner learning the basics')
    expect((await repliesOf(t, account)).dropped.map((row) => row.origin)).toEqual(dropped.map(() => 'search'))

    // The same window heard again reads none of the dropped ones.
    reads.length = 0
    await listenNow(t, account)
    expect(reads.flat().filter((post) => !namesSponsor(post))).toEqual([])

    const [row] = page ?? []
    if (row === undefined) throw new Error('nothing was dropped')
    await t.action(api.private.replies.draftDropped, { droppedId: row._id })
    await t.finishAllScheduledFunctions(() => {})
    const after = await repliesOf(t, account)
    expect(after.dropped.map((dropped) => dropped._id)).not.toContain(row._id)
    const drafted = after.waiting.find((reply) => reply.thread.url === row.thread.url)
    expect(drafted).toMatchObject({ origin: 'search', operatorAsked: true, status: 'draft' })
  })

  it("drafts a dropped Reddit thread in real mode only once the extension read its subreddit's rules this week", async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const thread = {
      url: 'https://www.reddit.com/r/n8n/comments/abc/forms/',
      title: 'Which form tool?',
      text: 'Looking for a form tool.',
      postedAt: Date.now(),
      author: null,
      reach: null,
      community: 'n8n',
    }
    await t.run((ctx) =>
      storeDropped(ctx, account, [{ externalId: 't3_abc', origin: 'search', thread, fit: NO_CUSTOMER, reason: 'no customer' }], {
        now: Date.now(),
        mock: false,
      })
    )
    const droppedId = await t.run(async (ctx) => {
      const row = await ctx.db.query('droppedThreads').first()
      if (row === null) throw new Error('nothing was dropped')
      return row._id
    })
    // The backend reads none of Reddit, so rules no sweep brought refuse the draft rather than leave the writer without them.
    await expect(t.action(api.private.replies.draftDropped, { droppedId })).rejects.toThrow(/could not read the rules of r\/n8n/)
    await t.run((ctx) =>
      storeCommunityRules(
        ctx,
        account._id,
        { name: 'n8n', rulesText: 'Be kind.', selfPromotion: 'allowed', reason: 'no rule against it' },
        Date.now()
      )
    )
    await t.action(api.private.replies.draftDropped, { droppedId })
    const reply = await t.run(async (ctx) => ctx.db.query('replies').first())
    expect(reply).toMatchObject({ inReplyTo: 't3_abc', operatorAsked: true })
  })

  it('reads again what a sweep kept past its limit, since the classifier did not drop it', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await t.run(async (ctx) => {
      await ctx.db.patch(account._id, { repliesPerDay: 20 })
    })
    const reads = classifierReading({ ...HEARD_FIT, score: 0.9 })
    await listenNow(t, account)
    const first = reads.flat().length
    const kept = await t.run(async (ctx) => (await ctx.db.query('replies').collect()).length)
    expect(first).toBeGreaterThan(kept)

    reads.length = 0
    await listenNow(t, account)
    // The ones past the sweep's limit come back; the kept ones have a reply and do not.
    expect(reads.flat()).toHaveLength(first - kept)
    expect(await t.run(async (ctx) => (await ctx.db.query('droppedThreads').collect()).length)).toBe(0)
  })

  it('forgets a dropped thread past its time', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const thread = {
      url: 'https://www.reddit.com/r/n8n/comments/abc1/',
      title: null,
      text: 'hi',
      postedAt: Date.now(),
      author: null,
      reach: null,
      community: null,
    }
    await t.run(async (ctx) => {
      await storeDropped(ctx, account, [{ externalId: 't3_abc1', origin: 'search', thread, fit: NO_CUSTOMER, reason: 'no customer' }], {
        now: Date.now(),
        mock: true,
      })
    })
    expect(await t.run(async (ctx) => [...(await droppedIds(ctx, account._id, Date.now()))])).toEqual(['t3_abc1'])
    // On Reddit a found thread is searched for twelve hours; it is remembered a day past that.
    const later = Date.now() + 37 * 3_600_000
    expect(await t.run(async (ctx) => [...(await droppedIds(ctx, account._id, later))])).toEqual([])
    await t.run(async (ctx) => {
      await storeDropped(ctx, account, [], { now: later, mock: true })
    })
    expect(await t.run(async (ctx) => (await ctx.db.query('droppedThreads').collect()).length)).toBe(0)
  })

  it('leaves out a forum post whose topic the account answered or passed on, but reads a comment in it', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'forum', forum: N8N_FORUM, handle: 'ada' })
      await ctx.db.insert('replies', {
        accountId: account._id,
        origin: 'search',
        inReplyTo: '328494',
        thread: {
          url: 'https://community.n8n.io/t/x/328494',
          title: null,
          text: 'HVAC question',
          postedAt: null,
          author: null,
          reach: null,
          community: null,
        },
        fit: HEARD_FIT,
        status: 'skipped',
        skipReason: 'You passed on it: not a customer.',
        skipWhy: 'not_a_customer',
        text: '',
        operatorAsked: true,
        heardAt: Date.now(),
        mock: true,
      })
      return account
    })
    const post = (externalId: string, origin: 'search' | 'comment') => ({
      url: `https://community.n8n.io/t/x/${externalId}`,
      title: 'HVAC question',
      text: 'A consultant offers their services.',
      postedAt: Date.now() - 600_000,
      author: { handle: 'sam', name: 'Sam' },
      reach: null,
      community: 'Questions',
      origin,
      externalId,
      comments: null,
    })
    const kept = await t.query(internal.internal.replies.ruledIn, {
      accountId: account._id,
      posts: [post('328494/5', 'search'), post('328494/6', 'comment'), post('3284940', 'search')],
    })
    expect(kept.map((heard) => heard.externalId)).toEqual(['328494/6', '3284940'])

    // The operator's own skip said why; a draft that went stale says nothing of the topic's later posts.
    await t.run(async (ctx) => {
      const [reply] = await ctx.db.query('replies').collect()
      if (reply === undefined) throw new Error('no reply')
      await ctx.db.patch(reply._id, { skipReason: 'Went stale: nobody posted it while the thread still took answers.', skipWhy: undefined })
    })
    const afterStale = await t.query(internal.internal.replies.ruledIn, { accountId: account._id, posts: [post('328494/5', 'search')] })
    expect(afterStale.map((heard) => heard.externalId)).toEqual(['328494/5'])
  })
})
