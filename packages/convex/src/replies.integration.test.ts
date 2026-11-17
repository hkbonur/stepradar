import { DRAFT_STALE_MS, asksAboutSponsor } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { instantAt } from './core/dates'
import { mockClassifier } from './providers/classifier/mock'
import { MOCK_WEAK_REPLY, MOCK_WEAK_THREADS, mockLlm } from './providers/llm/mock'
import { HEARD_FIT, TIMEZONE, insertAccount, insertPostedReply } from '../test/fixtures'
import { setup } from '../test/setup'

type Test = ReturnType<typeof setup>

/** The mock listener hears a fresh set every three hours, naming the sponsor in even windows and politics in odd ones. */
const WINDOW_MS = 3 * 3_600_000
const MORNING = instantAt('2026-10-14', 8, TIMEZONE)

beforeEach(() => {
  // Only Date is faked, and it keeps running, so the scheduler's timers and the rows' creation order are real.
  vi.useFakeTimers({ now: MORNING, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function listenNow(t: Test, account: Doc<'accounts'>): Promise<void> {
  await t.mutation(api.private.replies.listenNow, { accountId: account._id })
  await t.finishAllScheduledFunctions(() => {})
}

async function view(t: Test, account: Doc<'accounts'>) {
  const page = await t.query(api.private.replies.list, { accountId: account._id })
  if (!page) throw new Error('the account is gone')
  return page
}

async function setBudget(t: Test, account: Doc<'accounts'>, repliesPerDay: number): Promise<void> {
  await t.run(async (ctx) => {
    await ctx.db.patch(account._id, { cadence: { ...account.cadence, repliesPerDay } })
  })
}

let posts = 0

/** The operator posts the reply on X by hand, as drafted, and gives its link. */
async function operatorPosts(t: Test, reply: Doc<'replies'>): Promise<void> {
  posts += 1
  // Spelled out: an X id is past what a JavaScript number holds exactly.
  const url = `https://x.com/ada_automates/status/18500000000000${String(posts).padStart(5, '0')}`
  await t.mutation(api.private.replies.markPosted, { replyId: reply._id, text: reply.text, url })
}

/** A thread heard on X a moment ago, waiting for the writer. */
async function insertHeard(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  externalId: string,
  score = HEARD_FIT.score,
  text = 'How do you keep a webhook from running twice?'
): Promise<void> {
  await ctx.db.insert('replies', {
    accountId: account._id,
    origin: 'search',
    inReplyTo: externalId,
    thread: {
      url: `https://x.com/dana/status/${externalId}`,
      title: null,
      text,
      postedAt: Date.now() - 600_000,
      author: { handle: 'dana', name: 'Dana' },
      reach: 4_000,
      community: null,
    },
    fit: { ...HEARD_FIT, score },
    status: 'heard',
    text: '',
    operatorAsked: false,
    heardAt: Date.now(),
    mock: true,
  })
}

/** The window parity of the clock now: the mock names the sponsor in an even window. */
function sponsorWindow(): boolean {
  return Math.floor(Date.now() / WINDOW_MS) % 2 === 0
}

/** Engagement on X: listen, write within the budget, the operator posts by hand, the numbers. */
describe('engagement on X', () => {
  it('keeps what is worth answering, answers a post naming the sponsor, passes on what a rule covers, and drafts the rest for the operator', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 20)
    await t.mutation(api.private.accounts.sendMessage, { accountId: account._id, text: 'never reply to politics' })
    await t.finishAllScheduledFunctions(() => {})

    // Two sweeps three hours apart: one hears a post naming the sponsor, the other a post about politics.
    await listenNow(t, account)
    vi.setSystemTime(Date.now() + WINDOW_MS)
    await listenNow(t, account)

    const page = await view(t, account)
    expect(page.beingWritten).toEqual([])
    const all = [...page.waiting, ...page.skipped]
    // Per sweep, at most three found posts with reach; the old one is dropped. Mentions and comments come through the comment poll.
    const found = all.filter((reply) => reply.origin === 'search')
    expect(found).toHaveLength(all.length)
    expect(found.length).toBeLessThanOrEqual(6)
    expect(new Set(all.map((reply) => reply.inReplyTo)).size).toBe(all.length)

    expect(page.skipped.map((reply) => reply.skipReason)).toEqual(['My rule "Never reply to politics." covers this post.'])
    // Stepradar never posts, so every draft waits for the operator; every draft is a reply that fits X.
    expect(page.waiting.length).toBe(all.length - 1)
    // A stranger asking about the sponsor is the likeliest customer (ADR 0007): the answer says so, with the affiliation line.
    const asking = page.waiting.filter((reply) => asksAboutSponsor(reply.thread, 'Formstep'))
    expect(asking.length).toBeGreaterThan(0)
    for (const reply of asking) expect(reply.text).toContain("I'm building Formstep")
    for (const reply of page.waiting) expect(reply.text.length).toBeGreaterThan(0)
    for (const reply of page.waiting.filter((reply) => !asking.includes(reply))) expect(reply.text).not.toContain('Formstep')

    // The same window heard again answers nothing twice: no thread gets a second row.
    await listenNow(t, account)
    const rows = await t.run(async (ctx) => (await ctx.db.query('replies').collect()).map((reply) => reply.inReplyTo))
    expect(new Set(rows).size).toBe(rows.length)
  })

  it('drops what the classifier reads as off topic, and keeps its read on every post it keeps', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 20)
    const classify = mockClassifier.classify.bind(mockClassifier)
    const spy = vi.spyOn(mockClassifier, 'classify').mockImplementation(async (brief) => {
      const fits = await classify(brief)
      // The classifier reads the mention as small talk.
      return fits.map((fit, index) => (brief.posts[index]?.origin === 'mention' ? { ...fit, relevant: false, reason: 'small talk' } : fit))
    })
    await listenNow(t, account)
    // The mock listener hears five posts a query, and a sweep asks two (the pillars, the sponsor's name); the rules drop the ones
    // too old to answer before the classifier reads.
    const read = spy.mock.calls.flatMap(([brief]) => brief.posts)
    spy.mockRestore()
    expect(read.length).toBeGreaterThan(0)
    expect(read.length).toBeLessThan(10)

    const page = await view(t, account)
    const all = [...page.waiting, ...page.skipped]
    expect(all.filter((reply) => reply.origin === 'mention')).toEqual([])
    expect(all.length).toBeGreaterThan(0)
    for (const reply of all) expect(reply.fit).toMatchObject({ relevant: true, replyWorthy: true })
  })

  it("hears what the sponsor's profile adds, in a query of its own beside the pillars", async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 20)
    // The mock's posts say a term inside a sentence, so in lower case.
    const NAMED = /typeform/i
    const classify = vi.spyOn(mockClassifier, 'classify')
    await listenNow(t, account)
    const without = classify.mock.calls.flatMap(([brief]) => brief.posts).filter((post) => NAMED.test(post.text))
    expect(without).toEqual([])

    await t.run(async (ctx) => {
      await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Typeform'], searchTerms: [] } })
    })
    classify.mockClear()
    vi.setSystemTime(Date.now() + WINDOW_MS)
    await listenNow(t, account)
    const read = classify.mock.calls.flatMap(([brief]) => brief.posts)
    classify.mockRestore()
    // The classifier reads the pillars' posts as before, and the competitor's beside them.
    expect(read.some((post) => NAMED.test(post.text))).toBe(true)
    expect(read.some((post) => !NAMED.test(post.text))).toBe(true)
  })

  it('drafts within the day’s budget, and records the operator’s posted reply by its link', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 2)
    await listenNow(t, account)
    vi.setSystemTime(Date.now() + WINDOW_MS)
    await listenNow(t, account)
    const page = await view(t, account)
    // Two drafts today over two sweeps; what else was heard waits for tomorrow's budget.
    expect([page.waiting.length, page.draftedToday]).toEqual([2, 2])
    expect(page.beingWritten.length).toBeGreaterThan(0)
    const [first, second] = page.waiting
    if (!first || !second) throw new Error('the sweep left fewer than two drafts')

    await expect(
      t.mutation(api.private.replies.markPosted, { replyId: first._id, text: first.text, url: 'https://example.com/1' })
    ).rejects.toThrow('That is no link to your post or reply on X.')
    // The operator edited the draft before posting it: the record keeps the words that went out.
    await t.mutation(api.private.replies.markPosted, { replyId: first._id, text: '  Edited before posting.  ' })
    const after = await view(t, account)
    expect(after.posted.map((reply) => [reply._id, reply.text, reply.posted?.kind])).toEqual([
      [first._id, 'Edited before posting.', 'said'],
    ])
    // On X the draft was ready to post, so how much the operator changed is kept: here, all of it.
    expect(after.posted[0]?.posted?.editShare).toBe(1)
    await expect(t.mutation(api.private.replies.markPosted, { replyId: first._id, text: first.text })).rejects.toThrow(
      'This reply is posted; only a reply waiting for you can be marked posted.'
    )

    await t.mutation(api.private.replies.skip, { replyId: second._id })
    expect((await view(t, account)).skipped.map((reply) => [reply._id, reply.skipReason])).toContainEqual([second._id, 'You passed on it.'])
    const [heard] = after.beingWritten
    if (!heard) throw new Error('nothing waits to be written')
    await expect(t.mutation(api.private.replies.skip, { replyId: heard._id })).rejects.toThrow(
      'This reply is being written; only one waiting for you can be skipped.'
    )
  })

  it('spends the day’s budget on the thread that fits best, not on the one heard first', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 1)
    await t.run(async (ctx) => {
      await insertHeard(ctx, account, 'loose', 0.45)
      await insertHeard(ctx, account, 'close', 0.85)
    })
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })
    expect((await view(t, account)).waiting.map((reply) => reply.inReplyTo)).toEqual(['close'])
  })

  it('sends a reply the judge finds weak back to the writer once, keeps what it adds, and passes on a thread twice weak', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 20)
    await t.run(async (ctx) => {
      await insertHeard(ctx, account, 'good')
      await insertHeard(ctx, account, 'fixed', HEARD_FIT.score, `How do I dedupe a webhook? ${MOCK_WEAK_THREADS.once}`)
      await insertHeard(ctx, account, 'weak', HEARD_FIT.score, `What should I do? ${MOCK_WEAK_THREADS.always}`)
    })
    expect(await t.action(internal.internal.replies.writeReplies, { accountId: account._id })).toEqual({ drafts: 2, skipped: 1 })
    const after = await view(t, account)
    // Every draft that waits passed the judge, and says what it adds.
    expect(after.waiting.map((reply) => reply.inReplyTo).sort()).toEqual(['fixed', 'good'])
    expect(after.waiting.every((reply) => reply.judgeNote === 'It answers the thread with a step its author can try.')).toBe(true)
    expect(after.waiting.some((reply) => reply.text.includes(MOCK_WEAK_REPLY))).toBe(false)
    expect(after.skipped.map((reply) => [reply.inReplyTo, reply.skipReason])).toEqual([
      ['weak', 'The judge found it not worth posting: Answer the question the thread asks.'],
    ])
  })

  it('passes on a draft and a heard post nobody touched within a day', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 1)
    await listenNow(t, account)
    const before = await view(t, account)
    expect(before.waiting).toHaveLength(1)
    expect(before.beingWritten.length).toBeGreaterThan(0)

    vi.setSystemTime(Date.now() + DRAFT_STALE_MS + WINDOW_MS)
    await listenNow(t, account)
    const after = await view(t, account)
    const stale = after.skipped.filter((reply) => reply.skipReason?.startsWith('Went stale'))
    expect(stale.map((reply) => reply._id).sort()).toEqual([...before.waiting, ...before.beingWritten].map((reply) => reply._id).sort())
  })

  it('keeps a forum topic’s draft while the topic still takes answers', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      await ctx.db.patch(account._id, { platform: 'forum' })
      await insertHeard(ctx, { ...account, platform: 'forum' }, 'topic-1')
      return { ...account, platform: 'forum' as const }
    })
    const store = () => t.mutation(internal.internal.replies.storeHeardMutation, { accountId: account._id, mock: true, heard: [] })
    vi.setSystemTime(Date.now() + DRAFT_STALE_MS + WINDOW_MS)
    expect((await store()).stale).toBe(0)
    vi.setSystemTime(Date.now() + 2 * DRAFT_STALE_MS)
    expect((await store()).stale).toBe(1)
  })

  it('says why the operator skipped a draft, and shows the classifier their customers and the threads they turned down', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      await insertHeard(ctx, account, 'buyer', HEARD_FIT.score, 'Which tool chases clients for missing files?')
      await insertHeard(ctx, account, 'how-to', HEARD_FIT.score, 'How do I loop over items in n8n?')
      await insertHeard(ctx, account, 'late', HEARD_FIT.score, 'Anyone know a form tool for agencies?')
      return account
    })
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    const byTarget = (target: string) => {
      const reply = replies.find((row) => row.inReplyTo === target)
      if (!reply) throw new Error(`no reply to ${target}`)
      return reply
    }
    await t.run(async (ctx) => {
      for (const reply of replies) await ctx.db.patch(reply._id, { status: 'draft', text: 'A draft.' })
    })
    await operatorPosts(t, { ...byTarget('buyer'), text: 'A draft.' })
    await t.mutation(api.private.replies.skip, { replyId: byTarget('how-to')._id, why: 'not_a_customer' })
    await t.mutation(api.private.replies.skip, { replyId: byTarget('late')._id, why: 'already_answered' })
    const skipped = await t.run((ctx) => ctx.db.get(byTarget('how-to')._id))
    expect(skipped).toMatchObject({ status: 'skipped', skipWhy: 'not_a_customer', skipReason: 'You passed on it: not a customer.' })
    expect(await t.query(internal.internal.replies.examplesOf, { accountId: account._id })).toEqual([
      { text: 'Which tool chases clients for missing files?', customer: true },
      { text: 'How do I loop over items in n8n?', customer: false },
    ])
  })

  it('answers a post naming the sponsor unasked, and measures what posted replies brought back', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    if (!sponsorWindow()) vi.setSystemTime(Date.now() + WINDOW_MS)
    await listenNow(t, account)
    await t.finishAllScheduledFunctions(() => {})
    const asked = (await view(t, account)).waiting.find((reply) => reply.thread.text.includes('Formstep'))
    expect(asked).toMatchObject({ operatorAsked: false, status: 'draft' })
    expect(asked?.text).toContain('Formstep does that')
    if (!asked) throw new Error('the sweep drafted no answer to the post naming the sponsor')

    await operatorPosts(t, asked)
    await t.mutation(api.private.accounts.pullMetrics, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    const [posted] = (await view(t, account)).posted
    const counts = posted?.numbers?.counts
    if (posted === undefined || counts?.platform !== 'x') throw new Error('the reply on X has no numbers from X')
    expect(counts.impressions).toBeGreaterThan(0)

    // The report counts its reach, and lists it among what went out.
    const report = await t.query(api.private.report.forAccount, { accountId: account._id })
    expect(report?.funnel).toMatchObject({ items: 1, counted: 1, reach: counts.impressions, reached: 1, mock: true })
    expect(report?.posted).toMatchObject([{ kind: 'reply', _id: posted._id, numbers: posted.numbers }])

    // Past its window it is measured, and the analyst stops reading it.
    vi.setSystemTime(Date.now() + 8 * 24 * 3_600_000)
    await t.mutation(api.private.accounts.pullMetrics, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    expect((await view(t, account)).posted.map((reply) => reply.status)).toEqual(['measured'])
  })

  it('writes the thread the operator pasted first, whatever is left of the day’s budget', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 1)
    await listenNow(t, account)
    expect((await view(t, account)).waiting).toHaveLength(1)

    const url = 'https://x.com/dana/status/1840000000000000001'
    await t.action(api.private.replies.pasteThread, { accountId: account._id, url, text: 'How do you stop retries running twice?' })
    await t.finishAllScheduledFunctions(() => {})
    const page = await view(t, account)
    // It waits first, ahead of the drafts that reach more.
    expect(page.waiting).toHaveLength(2)
    expect(page.waiting[0]).toMatchObject({ origin: 'pasted', status: 'draft', inReplyTo: '1840000000000000001', thread: { reach: null } })
    expect(page.beingWritten.length).toBeGreaterThan(0)
  })

  it("tells the writer the name a thread was found by, a competitor's as one, and lets it name the sponsor only where the dial has room", async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 20)
    await t.run(async (ctx) => {
      const workspace = await ctx.db.get(account.workspaceId)
      if (!workspace) throw new Error('no workspace')
      await ctx.db.patch(workspace._id, { sponsorProfile: { competitors: ['Tally'], searchTerms: ['client intake form'] } })
      // Four replies posted this week name nobody, so the fixture's 40% dial has room for one that does.
      for (let posted = 0; posted < 4; posted += 1)
        await insertPostedReply(ctx, account, { heardAt: Date.now() - 3_600_000, impressions: 0, follows: 0 })
      await insertHeard(ctx, account, 'tally', HEARD_FIT.score, 'Just use Tally for the intake form.')
      await insertHeard(ctx, account, 'term', HEARD_FIT.score, 'Which client intake form do you send?')
      await insertHeard(ctx, account, 'pillar')
      for (const reply of await ctx.db.query('replies').collect()) {
        if (reply.inReplyTo === 'tally') await ctx.db.patch(reply._id, { names: 'Tally' })
        if (reply.inReplyTo === 'term') await ctx.db.patch(reply._id, { names: 'client intake form' })
      }
    })
    const briefs: { thread: string; names: unknown; mayNameSponsor: boolean }[] = []
    const write = mockLlm.writeReply.bind(mockLlm)
    vi.spyOn(mockLlm, 'writeReply').mockImplementation(async (brief) => {
      briefs.push({ thread: brief.thread.text, names: brief.names, mayNameSponsor: brief.mayNameSponsor })
      return write(brief)
    })
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })
    const by = (text: string) => briefs.find((brief) => brief.thread.startsWith(text))
    expect(by('Just use Tally')).toMatchObject({ names: { term: 'Tally', competitor: true }, mayNameSponsor: true })
    expect(by('Which client intake form')).toMatchObject({ names: { term: 'client intake form', competitor: false } })
    expect(by('How do you keep a webhook')).toMatchObject({ names: null })
  })

  it('writes a thread the account passed on again when the operator picks it, with the thread as it reads now', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    const url = 'https://x.com/dana/status/41'
    const first = await t.action(api.private.replies.pasteThread, { accountId: account._id, url, text: 'How do you dedupe a webhook?' })
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.replies.skip, { replyId: first })
    // Waiting or posted, a thread takes no second reply; passed on, it is asked for again.
    const again = await t.action(api.private.replies.pasteThread, {
      accountId: account._id,
      url,
      text: 'How do you dedupe a webhook? Edit: on retries.',
    })
    expect(again).toBe(first)
    await t.finishAllScheduledFunctions(() => {})
    const page = await view(t, account)
    expect(page.waiting.map((reply) => [reply._id, reply.thread.text, reply.operatorAsked])).toEqual([
      [first, 'How do you dedupe a webhook? Edit: on retries.', true],
    ])
    await expect(t.action(api.private.replies.pasteThread, { accountId: account._id, url, text: 'Once more' })).rejects.toThrow(
      'This thread already has a reply; it is on this page.'
    )
  })

  it('keeps the sponsor within the dial over the drafts of one sweep and the drafts that wait', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await setBudget(t, account, 20)
    // Four replies posted this week name nobody, at the fixture's 40% dial.
    for (let posted = 0; posted < 4; posted += 1) {
      await t.run((ctx) => insertPostedReply(ctx, account, { heardAt: Date.now() - 3_600_000, impressions: 0, follows: 0 }))
    }
    const write = mockLlm.writeReply.bind(mockLlm)
    vi.spyOn(mockLlm, 'writeReply').mockImplementation(async (brief) =>
      brief.mayNameSponsor ? { kind: 'reply', text: `${brief.affiliationLine} Formstep does that.` } : write(brief)
    )
    const naming = async () => (await view(t, account)).waiting.filter((reply) => reply.text.includes('Formstep does that.'))
    const writeHeard = async (count: number) => {
      for (let index = 0; index < count; index += 1) await t.run((ctx) => insertHeard(ctx, account, `${Date.now()}-${index}`))
      await t.action(internal.internal.replies.writeReplies, { accountId: account._id })
    }

    // Each draft counts as posted the moment it is written, naming the sponsor or not: 1 of 5, 2 of 6, not 3 of 7, then 3 of 8.
    await writeHeard(4)
    expect((await view(t, account)).waiting).toHaveLength(4)
    expect(await naming()).toHaveLength(3)
    // The next run counts the four drafts that wait: not 4 of 9, then 4 of 10.
    await writeHeard(2)
    expect(await naming()).toHaveLength(4)
    // Then the dial is full: 5 of 11 would pass it.
    await writeHeard(1)
    expect(await naming()).toHaveLength(4)
  })
})
