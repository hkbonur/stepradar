import { DRAFT_STALE_MS, REPLY_FRESH_MS, asksAboutSponsor, namesSponsor } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { instantAt } from './core/dates'
import { mockClassifier } from './providers/classifier/mock'
import { MOCK_WEAK_REPLY, MOCK_WEAK_THREADS, mockLlm } from './providers/llm/mock'
import { HEARD_FIT, TIMEZONE, insertAccount, insertPostedReply } from '../test/fixtures'
import { LISTENER_WINDOW_MS as WINDOW_MS } from '../test/listener'
import { repliesOf } from '../test/replies'
import { setup } from '../test/setup'
import { enqueueJob } from './jobs/queue'

// The listener hears a fresh set every three hours, naming the sponsor in even windows and politics in odd ones (test/listener.ts).
vi.mock('./providers/platforms/mock/search', async () => {
  const { testListener } = await import('../test/listener')
  return { mockSearch: () => testListener }
})

type Test = ReturnType<typeof setup>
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

const view = repliesOf

async function setBudget(t: Test, account: Doc<'accounts'>, repliesPerDay: number): Promise<void> {
  await t.run(async (ctx) => {
    await ctx.db.patch(account._id, { repliesPerDay })
  })
}

let posts = 0

/** The operator posts the reply on Reddit by hand, as drafted, and gives its link. */
async function operatorPosts(t: Test, reply: Doc<'replies'>): Promise<void> {
  posts += 1
  const url = `${reply.thread.url}comment/c${posts}/`
  await t.mutation(api.private.replies.markPosted, { replyId: reply._id, text: reply.text, url })
}

/** A Reddit account, which the test listener hears for. */
function onReddit(t: Test): Promise<Doc<'accounts'>> {
  return t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
}

/** A thread heard a moment ago on the account's platform, waiting for the writer. */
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
      url:
        account.forum === undefined ? `https://www.reddit.com/r/test/comments/${externalId}/` : `${account.forum.origin}/t/${externalId}`,
      title: null,
      text,
      postedAt: Date.now() - 600_000,
      author: { handle: 'dana', name: 'dana' },
      reach: 40,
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

/** Engagement on Reddit: listen, write within the budget, the judge reads, the operator posts by hand. */
describe('engagement on Reddit', () => {
  it('keeps what is worth answering, answers a post naming the sponsor, passes on what a rule covers, and drafts the rest for the operator', async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 20)
    await t.mutation(api.private.memory.add, { accountId: account._id, kind: 'rule', text: 'never reply to politics' })

    // Two sweeps three hours apart: one hears a post naming the sponsor, the other a post about politics.
    await listenNow(t, account)
    vi.setSystemTime(Date.now() + WINDOW_MS)
    await listenNow(t, account)

    const page = await view(t, account)
    expect(page.beingWritten).toEqual([])
    const all = [...page.waiting, ...page.skipped]
    // Per sweep, at most three found posts; the old one is dropped. Comments come through the comment poll.
    const found = all.filter((reply) => reply.origin === 'search')
    expect(found).toHaveLength(all.length)
    expect(found.length).toBeLessThanOrEqual(6)
    expect(new Set(all.map((reply) => reply.inReplyTo)).size).toBe(all.length)

    expect(page.skipped.map((reply) => reply.skipReason)).toEqual(['My rule "Never reply to politics." covers this post.'])
    // Stepradar never posts on its own, so every draft waits for the operator.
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
    const account = await onReddit(t)
    await setBudget(t, account, 20)
    const classify = mockClassifier.classify.bind(mockClassifier)
    const offTopic = new Set<string>()
    const spy = vi.spyOn(mockClassifier, 'classify').mockImplementation(async (brief) => {
      const fits = await classify(brief)
      // The classifier reads every other post as small talk; one that asks about the sponsor is kept whatever it reads (ADR 0007).
      return fits.map((fit, index) => {
        const post = brief.posts[index]
        if (post === undefined || index % 2 === 0 || namesSponsor(post.text, 'Formstep')) return fit
        offTopic.add(post.text)
        return { ...fit, relevant: false, reason: 'small talk' }
      })
    })
    await listenNow(t, account)
    // The mock listener hears five posts a query, and a sweep asks two (what is new, the sponsor's name); the rules drop the ones
    // too old to answer before the classifier reads.
    const read = spy.mock.calls.flatMap(([brief]) => brief.posts)
    spy.mockRestore()
    expect(read.length).toBeGreaterThan(0)
    expect(read.length).toBeLessThan(10)

    const page = await view(t, account)
    const all = [...page.waiting, ...page.skipped]
    expect(offTopic.size).toBeGreaterThan(0)
    expect(all.filter((reply) => offTopic.has(reply.thread.text))).toEqual([])
    expect(all.length).toBeGreaterThan(0)
    for (const reply of all) expect(reply.fit).toMatchObject({ relevant: true, replyWorthy: true })
  })

  it("hears what the sponsor's profile adds, in a query of its own beside what is new", async () => {
    const t = setup()
    const account = await onReddit(t)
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
    // The classifier reads what is new as before, and the competitor's posts beside it.
    expect(read.some((post) => NAMED.test(post.text))).toBe(true)
    expect(read.some((post) => !NAMED.test(post.text))).toBe(true)
  })

  it('drafts within the day’s budget, and records the operator’s posted reply by its link', async () => {
    const t = setup()
    const account = await onReddit(t)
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
    ).rejects.toThrow('That is no link to your item on Reddit.')
    // The operator edited the draft before posting it: the record keeps the words that went out.
    await t.mutation(api.private.replies.markPosted, { replyId: first._id, text: '  Edited before posting.  ' })
    const after = await view(t, account)
    expect(after.posted.map((reply) => [reply._id, reply.text, reply.posted?.kind])).toEqual([
      [first._id, 'Edited before posting.', 'said'],
    ])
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
    const account = await onReddit(t)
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
    const account = await onReddit(t)
    await setBudget(t, account, 20)
    await t.run(async (ctx) => {
      await insertHeard(ctx, account, 'good')
      await insertHeard(ctx, account, 'fixed', HEARD_FIT.score, `How do I dedupe a webhook? ${MOCK_WEAK_THREADS.once}`)
      await insertHeard(ctx, account, 'weak', HEARD_FIT.score, `What should I do? ${MOCK_WEAK_THREADS.always}`)
    })
    expect(await t.action(internal.internal.replies.writeReplies, { accountId: account._id })).toEqual({
      drafts: 2,
      skipped: 1,
      briefed: 2,
    })
    const after = await view(t, account)
    // Every draft that waits passed the judge, and says what it adds.
    expect(after.waiting.map((reply) => reply.inReplyTo).sort()).toEqual(['fixed', 'good'])
    expect(after.waiting.every((reply) => reply.judgeNote === 'It answers the thread with a step its author can try.')).toBe(true)
    expect(after.waiting.some((reply) => reply.text.includes(MOCK_WEAK_REPLY))).toBe(false)
    expect(after.skipped.map((reply) => [reply.inReplyTo, reply.skipReason])).toEqual([
      ['weak', 'The judge found it not worth posting: Answer the question the thread asks.'],
    ])
  })

  it('lists a thread the judge passed on, and drafts it anyway when the operator asks, with the judge’s doubt said', async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 1)
    await t.run(async (ctx) => {
      await insertHeard(ctx, account, 'weak', HEARD_FIT.score, `What should I do? ${MOCK_WEAK_THREADS.always}`)
    })
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })
    const passed = await t.query(api.private.replies.passed, { accountId: account._id })
    expect(passed).toMatchObject([{ reason: 'The judge found it not worth posting: Answer the question the thread asks.' }])
    const [row] = passed ?? []
    if (!row) throw new Error('the judge passed on nothing')
    // A day later, past what the budget allows today: the operator's ask is written first, and goes stale from now.
    vi.setSystemTime(Date.now() + DRAFT_STALE_MS + 60_000)
    await t.run(async (ctx) => insertHeard(ctx, account, 'other'))
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })

    await t.mutation(api.private.replies.draftAnyway, { replyId: row._id })
    await t.finishAllScheduledFunctions(() => {})
    const after = await view(t, account)
    const drafted = after.waiting.find((reply) => reply._id === row._id)
    expect(drafted).toMatchObject({
      status: 'draft',
      operatorAsked: true,
      judgeNote: 'The judge still doubts it: Answer the question the thread asks.',
    })
    expect(await t.query(api.private.replies.passed, { accountId: account._id })).toEqual([])
  })

  it('drafts anyway only what the writer or the judge passed on, never a draft the operator skipped', async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 20)
    await t.run(async (ctx) => insertHeard(ctx, account, 'good'))
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })
    const [draft] = (await view(t, account)).waiting
    if (!draft) throw new Error('the writer drafted nothing')
    await t.mutation(api.private.replies.skip, { replyId: draft._id, why: 'not_a_customer' })
    expect(await t.query(api.private.replies.passed, { accountId: account._id })).toEqual([])
    await expect(t.mutation(api.private.replies.draftAnyway, { replyId: draft._id })).rejects.toThrow(
      /Only a thread the writer or the judge passed on/
    )
  })

  it('passes on a draft and a heard post nobody touched while their thread took answers', async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 1)
    await listenNow(t, account)
    const before = await view(t, account)
    expect(before.waiting).toHaveLength(1)
    expect(before.beingWritten.length).toBeGreaterThan(0)

    vi.setSystemTime(Date.now() + REPLY_FRESH_MS.search + WINDOW_MS)
    await listenNow(t, account)
    const after = await view(t, account)
    const stale = after.skipped.filter((reply) => reply.skipReason?.startsWith('Went stale'))
    expect(stale.map((reply) => reply._id).sort()).toEqual([...before.waiting, ...before.beingWritten].map((reply) => reply._id).sort())
  })

  it('keeps a forum topic’s draft while the topic still takes answers', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'forum' })
      await insertHeard(ctx, account, '41')
      return account
    })
    const store = () =>
      t.mutation(internal.internal.replies.storeHeardMutation, { accountId: account._id, mock: true, heard: [], dropped: [] })
    vi.setSystemTime(Date.now() + DRAFT_STALE_MS + WINDOW_MS)
    expect((await store()).stale).toBe(0)
    vi.setSystemTime(Date.now() + 2 * DRAFT_STALE_MS)
    expect((await store()).stale).toBe(1)
  })

  it('says why the operator skipped a draft, and shows the classifier their customers and the threads they turned down', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      await insertHeard(ctx, account, 'customer', HEARD_FIT.score, 'Which tool chases clients for missing files?')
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
    await operatorPosts(t, { ...byTarget('customer'), text: 'A draft.' })
    await t.mutation(api.private.replies.skip, { replyId: byTarget('how-to')._id, why: 'not_a_customer' })
    await t.mutation(api.private.replies.skip, { replyId: byTarget('late')._id, why: 'already_answered' })
    const skipped = await t.run((ctx) => ctx.db.get(byTarget('how-to')._id))
    expect(skipped).toMatchObject({ status: 'skipped', skipWhy: 'not_a_customer', skipReason: 'You passed on it: not a customer.' })
    expect(await t.query(internal.internal.replies.examplesOf, { accountId: account._id })).toEqual([
      { text: 'Which tool chases clients for missing files?', customer: true },
      { text: 'How do I loop over items in n8n?', customer: false },
    ])
  })

  it('answers a post naming the sponsor unasked, and keeps the reply the operator posted as final', async () => {
    const t = setup()
    const account = await onReddit(t)
    if (!sponsorWindow()) vi.setSystemTime(Date.now() + WINDOW_MS)
    await listenNow(t, account)
    await t.finishAllScheduledFunctions(() => {})
    const asked = (await view(t, account)).waiting.find((reply) => reply.thread.text.includes('Formstep'))
    expect(asked).toMatchObject({ operatorAsked: false, status: 'draft' })
    expect(asked?.text).toContain('Formstep does that')
    if (!asked) throw new Error('the sweep drafted no answer to the post naming the sponsor')

    await operatorPosts(t, asked)
    // A posted reply is final: it stays posted, and lists among what went out.
    expect((await view(t, account)).posted).toMatchObject([{ _id: asked._id, status: 'posted' }])
  })

  it('writes a dropped thread the operator asks for first, whatever is left of the day’s budget', async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 1)
    await listenNow(t, account)
    expect((await view(t, account)).waiting).toHaveLength(1)

    const droppedId = await t.run((ctx) =>
      ctx.db.insert('droppedThreads', {
        accountId: account._id,
        externalId: 't3_retries',
        thread: {
          url: 'https://www.reddit.com/r/test/comments/retries/',
          title: null,
          text: 'How do you stop retries running twice?',
          postedAt: Date.now() - 3_600_000,
          author: { handle: 'dana', name: 'dana' },
          reach: 40,
          community: null,
        },
        fit: { ...HEARD_FIT, relevant: false },
        reason: 'no customer: a beginner learning the basics',
        droppedAt: Date.now(),
        keepUntil: Date.now() + 86_400_000,
        mock: true,
      })
    )
    await t.action(api.private.replies.draftDropped, { droppedId })
    await t.finishAllScheduledFunctions(() => {})
    const page = await view(t, account)
    // It is drafted beside the one the budget allowed.
    expect(page.waiting).toHaveLength(2)
    expect(page.waiting.find((reply) => reply.operatorAsked)).toMatchObject({ origin: 'search', status: 'draft', inReplyTo: 't3_retries' })
  })

  it("tells the writer the name a thread was found by, a competitor's as one, and lets it name the sponsor only where the dial has room", async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 20)
    await t.run(async (ctx) => {
      const workspace = await ctx.db.get(account.workspaceId)
      if (!workspace) throw new Error('no workspace')
      await ctx.db.patch(workspace._id, { sponsorProfile: { competitors: ['Tally'], searchTerms: ['client intake form'] } })
      // Nine replies posted this week name nobody, so the dial's tenth has room for one that does.
      for (let posted = 0; posted < 9; posted += 1) await insertPostedReply(ctx, account, { heardAt: Date.now() - 3_600_000 })
      await insertHeard(ctx, account, 'tally', HEARD_FIT.score, 'Just use Tally for the intake form.')
      await insertHeard(ctx, account, 'term', HEARD_FIT.score, 'Which client intake form do you send?')
      await insertHeard(ctx, account, 'unnamed')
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

  it('keeps the sponsor within the dial over the drafts of one sweep and the drafts that wait', async () => {
    const t = setup()
    const account = await onReddit(t)
    await setBudget(t, account, 20)
    // Nine replies posted this week name nobody, and the dial allows a tenth.
    for (let posted = 0; posted < 9; posted += 1) {
      await t.run((ctx) => insertPostedReply(ctx, account, { heardAt: Date.now() - 3_600_000 }))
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

    // Each draft counts as posted the moment it is written, naming the sponsor or not: 1 of 10, then not 2 of 11, 12 or 13.
    await writeHeard(4)
    expect((await view(t, account)).waiting).toHaveLength(4)
    expect(await naming()).toHaveLength(1)
    // The next run counts the four drafts that wait: not 2 of 14 to 19.
    await writeHeard(6)
    expect(await naming()).toHaveLength(1)
    // Then the dial has room again: 2 of 20.
    await writeHeard(1)
    expect(await naming()).toHaveLength(2)
  })
})

describe('one writer at a time', () => {
  /** A write_replies job of the account's, queued or running. */
  function insertWrite(ctx: MutationCtx, account: Doc<'accounts'>, status: 'queued' | 'running') {
    return ctx.db.insert('jobs', {
      kind: 'write_replies',
      role: 'writer',
      status,
      accountId: account._id,
      attempts: status === 'running' ? 1 : 0,
      createdAt: Date.now(),
      ...(status === 'running' ? { startedAt: Date.now() } : {}),
    })
  }

  const writesOf = (t: Test, account: Doc<'accounts'>) =>
    t.run(async (ctx) =>
      (await ctx.db.query('jobs').collect()).filter((job) => job.accountId === account._id && job.kind === 'write_replies')
    )

  it('queues no second writer while one is queued or running for the account', async () => {
    const t = setup()
    const account = await onReddit(t)
    const other = await t.run((ctx) => insertAccount(ctx, { handle: 'bea_builds', platform: 'reddit' }))
    for (const status of ['queued', 'running'] as const) {
      const writer = await t.run((ctx) => insertWrite(ctx, account, status))
      // The operator asks for a dropped thread's reply while it works: the writer at work answers it.
      expect(await t.run((ctx) => enqueueJob(ctx, { kind: 'write_replies', accountId: account._id }))).toBe(writer)
      expect((await writesOf(t, account)).filter((job) => job.status !== 'done')).toHaveLength(1)
      await t.run((ctx) => ctx.db.patch(writer, { status: 'done' }))
    }
    // Another account's writer is its own.
    await t.run((ctx) => insertWrite(ctx, account, 'running'))
    await t.run((ctx) => enqueueJob(ctx, { kind: 'write_replies', accountId: other._id }))
    expect(await writesOf(t, other)).toHaveLength(1)
  })

  it('has the writer at work queue the next run as it ends, for what it left and for what was heard while it ran', async () => {
    const t = setup()
    const account = await onReddit(t)
    const writer = await t.run((ctx) => insertWrite(ctx, account, 'running'))
    const since = Date.now()
    const queued = async () => (await writesOf(t, account)).filter((job) => job.status === 'queued')

    // Nothing left and nothing new: it stops there.
    await t.mutation(internal.internal.replies.writeAgain, { accountId: account._id, jobId: writer, more: false, since })
    expect(await queued()).toHaveLength(0)

    // A thread heard while it ran, whose own enqueue found it at work.
    await t.run((ctx) => insertHeard(ctx, account, 'heard-meanwhile'))
    await t.mutation(internal.internal.replies.writeAgain, { accountId: account._id, jobId: writer, more: false, since })
    expect(await queued()).toHaveLength(1)

    // Only one follow-up, however often it is asked for.
    await t.mutation(internal.internal.replies.writeAgain, { accountId: account._id, jobId: writer, more: true, since })
    expect(await queued()).toHaveLength(1)
  })

  it('writes every heard thread on the session, one run after another', async () => {
    const t = setup()
    const account = await onReddit(t)
    await t.run(async (ctx) => {
      await insertHeard(ctx, account, 'first')
      await insertHeard(ctx, account, 'second')
    })
    vi.stubEnv('PROVIDERS_MODE', 'real')
    try {
      // The session drafts each reply: stand in for it with the mock, one reply a run as on the session.
      const llm = await import('./providers/llm')
      vi.spyOn(llm, 'llmProvider').mockReturnValue(mockLlm)
      await t.run((ctx) => enqueueJob(ctx, { kind: 'write_replies', accountId: account._id }))
      await t.finishAllScheduledFunctions(() => {})
    } finally {
      vi.unstubAllEnvs()
    }
    expect((await view(t, account)).waiting.map((reply) => reply.inReplyTo).sort()).toEqual(['first', 'second'])
    expect((await writesOf(t, account)).map((job) => job.status)).toEqual(['done', 'done'])
  })
})
