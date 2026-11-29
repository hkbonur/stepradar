import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleOf } from '@stepradar/shared'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { instantAt } from './core/dates'
import { NO_SESSION_REFUSAL } from './core/model'
import { enqueueJob } from './jobs/queue'
import { HEARD_FIT, TIMEZONE, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const HOUR = 3_600_000
const NOW = instantAt('2026-10-14', 12, TIMEZONE)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

/** A reply draft waiting for the operator: a found thread `hoursAgo` old, written `writtenHoursAgo` ago, or a comment's answer. */
async function insertDraft(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  fields: { inReplyTo: string; origin: 'search' | 'comment'; hoursAgo: number; writtenHoursAgo?: number; openedAt?: number }
): Promise<Id<'replies'>> {
  const written = NOW - (fields.writtenHoursAgo ?? 1) * HOUR
  return ctx.db.insert('replies', {
    accountId: account._id,
    origin: fields.origin,
    inReplyTo: fields.inReplyTo,
    thread: {
      url: `https://www.reddit.com/r/n8n/comments/${fields.inReplyTo}/`,
      title: null,
      text: 'How do you keep a webhook from running twice?',
      postedAt: NOW - fields.hoursAgo * HOUR,
      author: { handle: 'dana', name: 'dana' },
      reach: 40,
      community: 'n8n',
    },
    fit: HEARD_FIT,
    status: 'draft',
    text: 'Cap the retries at three.',
    judgeNote: 'It names the cap nobody gave.',
    operatorAsked: false,
    heardAt: written,
    writtenAt: written,
    ...(fields.openedAt === undefined ? {} : { openedAt: fields.openedAt }),
    mock: true,
  })
}

function insertComment(ctx: MutationCtx, account: Doc<'accounts'>, externalId: string, postedAt: number): Promise<Id<'comments'>> {
  return ctx.db.insert('comments', {
    accountId: account._id,
    externalId,
    inReplyTo: 't1_own1',
    author: { handle: 'dana_ops', name: 'Dana' },
    text: 'Which queue?',
    url: `https://www.reddit.com/r/n8n/comments/p1/comment/${externalId}/`,
    community: 'n8n',
    postedAt,
    status: 'new',
    heardAt: postedAt,
    mock: true,
  })
}

/** A job of the account's that finished `minutesAgo`: done, or failed with an error, a refusal when `refused`. */
function insertJob(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  fields: { kind: 'match' | 'listen'; minutesAgo: number } & ({ status: 'done' } | { status: 'failed'; error: string; refused: boolean })
): Promise<Id<'jobs'>> {
  const { kind, minutesAgo, ...outcome } = fields
  const at = Date.now() - minutesAgo * 60_000
  return ctx.db.insert('jobs', {
    kind,
    role: kind === 'match' ? 'analyst' : 'researcher',
    accountId: account._id,
    attempts: 1,
    createdAt: at,
    finishedAt: at,
    ...outcome,
  })
}

function askSession(ctx: MutationCtx, createdAt: number): Promise<Id<'modelRequests'>> {
  return ctx.db.insert('modelRequests', {
    purpose: 'judge a reply draft',
    system: '',
    prompt: 'Is it good?',
    schema: '{}',
    status: { kind: 'queued' },
    createdAt,
  })
}

describe('the inbox', () => {
  it('lists drafts, comments with their answers and switchers across accounts, the soonest stale first', async () => {
    const t = setup()
    const reddit = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const other = await t.run((ctx) => insertAccount(ctx, { handle: 'iris_ships', platform: 'reddit' }))
    const commentId = await t.run((ctx) => insertComment(ctx, reddit, 'c-1', NOW - HOUR))
    const answer = await t.run((ctx) => insertDraft(ctx, reddit, { inReplyTo: 'c-1', origin: 'comment', hoursAgo: 1 }))
    // Stale when its thread stops taking answers, three days after it was posted: the older thread goes first.
    const fresh = await t.run((ctx) => insertDraft(ctx, reddit, { inReplyTo: 't3_f1', origin: 'search', hoursAgo: 1 }))
    const older = await t.run((ctx) => insertDraft(ctx, other, { inReplyTo: 't3_f2', origin: 'search', hoursAgo: 6, writtenHoursAgo: 5 }))
    // Opened, so it keeps a week for its link.
    const opened = await t.run((ctx) => insertDraft(ctx, reddit, { inReplyTo: 't3_f3', origin: 'search', hoursAgo: 1, openedAt: NOW }))
    const switcherId = await t.run((ctx) =>
      ctx.db.insert('switchers', {
        accountId: other._id,
        externalId: 't3_s1',
        url: 'https://www.reddit.com/r/n8n/comments/s1/',
        title: 'Typeform keeps eating our budget',
        text: 'the conditional logic limits are killing us',
        author: { handle: 'dana_ops', name: 'Dana' },
        community: 'n8n',
        stuckWith: { competitor: 'Typeform', problem: 'the conditional logic limits are killing us' },
        postedAt: NOW - HOUR,
        foundAt: NOW - HOUR,
        status: 'new',
        mock: true,
      })
    )

    const inbox = await t.query(api.private.inbox.view, { now: Date.now() })
    // The comment's answer shows with its comment, not on its own, and goes stale in two days; what never goes stale comes last.
    expect(inbox.items.map((item) => item.id)).toEqual([commentId, older, fresh, opened, switcherId])
    expect(inbox.items[1]).toMatchObject({ kind: 'reply', summary: 'It names the cap nobody gave.', community: 'n8n', posting: null })
    expect(inbox.items[0]).toMatchObject({ kind: 'comment', answer: 'draft', title: 'Which queue?' })
    expect(inbox.items[4]).toMatchObject({ kind: 'switcher', title: 'u/dana_ops is stuck with Typeform', staleAt: null })
    expect(inbox.count).toBe(5)

    // The open item reads the comment with its drafted answer, posted by hand: Submit answers only a thread.
    const open = await t.query(api.private.inbox.item, { item: { kind: 'comment', id: commentId }, now: Date.now() })
    expect(open).toMatchObject({ kind: 'comment', answer: { kind: 'draft', reply: { _id: answer }, post: { kind: 'by_hand' } } })

    // Let the comment go: its draft goes with it, and the open item says it no longer waits.
    await t.mutation(api.private.comments.letGo, { commentId })
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).items.map((item) => item.id)).toEqual([
      older,
      fresh,
      opened,
      switcherId,
    ])
    expect(await t.query(api.private.inbox.item, { item: { kind: 'comment', id: commentId }, now: Date.now() })).toBeNull()
    expect((await t.run((ctx) => ctx.db.get(answer)))?.status).toBe('skipped')
    await expect(t.mutation(api.private.comments.letGo, { commentId })).rejects.toThrow(
      'Only a comment that waits for its answer can be let go.'
    )
  })

  it('keeps a comment let go while its answer was being judged, and lets go one no answer reached in time', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const comment = (externalId: string, postedAt: number) =>
      t.run((ctx) =>
        ctx.db.insert('comments', {
          accountId: account._id,
          externalId,
          inReplyTo: 't1_own1',
          author: { handle: 'dana_ops', name: 'Dana' },
          text: 'Which queue?',
          url: `https://www.reddit.com/r/n8n/comments/p1/comment/${externalId}/`,
          postedAt,
          status: 'new',
          heardAt: postedAt,
          mock: true,
        })
      )
    const letGo = await comment('c-1', NOW - HOUR)
    await t.mutation(api.private.comments.letGo, { commentId: letGo })
    // A pass that judged it before the operator let it go stores no answer for it.
    await t.mutation(internal.internal.replies.storeHeardMutation, {
      accountId: account._id,
      mock: true,
      dropped: [],
      heard: [
        {
          post: {
            origin: 'comment',
            externalId: 'c-1',
            url: 'https://www.reddit.com/r/n8n/comments/p1/comment/c1/',
            title: null,
            text: 'Which queue?',
            postedAt: NOW - HOUR,
            author: { handle: 'dana_ops', name: 'Dana' },
            reach: null,
            community: null,
          },
          fit: HEARD_FIT,
        },
      ],
    })
    expect(await t.run((ctx) => ctx.db.query('replies').collect())).toEqual([])
    expect((await t.run((ctx) => ctx.db.get(letGo)))?.status).toBe('let_go')

    // Two days without an answer: the next poll's store lets it go.
    const cold = await comment('c-2', NOW - 49 * HOUR)
    await t.mutation(internal.internal.comments.store, { accountId: account._id, heard: [], mock: true })
    expect((await t.run((ctx) => ctx.db.get(cold)))?.status).toBe('let_go')
  })
})

describe('the inbox blockers', () => {
  it('says no session listens while asks wait, and closes once one asks for work', async () => {
    const t = setup()
    const now = Date.now()
    await t.run((ctx) => askSession(ctx, now))
    const [blocker] = (await t.query(api.private.inbox.view, { now })).blockers
    expect(blocker).toMatchObject({ kind: 'session', title: 'Claude Code is not listening', command: '/stepradar:listen' })

    // The plugin's model_wait claims it: a session listens.
    await t.mutation(api.private.model.claim, {})
    const listening = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(listening.blockers).toEqual([])
    expect(listening.status.session).toMatchObject({ listening: true, lastSeenAt: expect.any(Number) })

    // Gone past two minutes, with a claim past its five: closed, and an ask that waits says so again.
    const later = Date.now() + 6 * 60_000
    expect((await t.query(api.private.inbox.view, { now: later })).blockers).toEqual([])
    await t.run((ctx) => askSession(ctx, later))
    expect((await t.query(api.private.inbox.view, { now: later })).blockers.map((row) => row.kind)).toEqual(['session'])
  })

  it('shows a job failed for want of a session as the session blocker, once', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    await t.run((ctx) =>
      insertJob(ctx, account, { kind: 'listen', minutesAgo: 1, status: 'failed', error: NO_SESSION_REFUSAL, refused: true })
    )
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).blockers.map((row) => row.kind)).toEqual(['session'])
    await t.mutation(api.private.model.claim, {})
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).blockers).toEqual([])
  })

  it('says when a job failed with a refusal, until later work of its kind is done', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    // A bug is no blocker: the operator cannot act on its words.
    await t.run((ctx) =>
      insertJob(ctx, account, { kind: 'listen', minutesAgo: 30, status: 'failed', error: 'x is undefined', refused: false })
    )
    const jobId = await t.run((ctx) =>
      insertJob(ctx, account, {
        kind: 'match',
        minutesAgo: 20,
        status: 'failed',
        error: 'The forum refused the read: try later.',
        refused: true,
      })
    )
    const [blocker] = (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
    expect(blocker).toMatchObject({ kind: 'job', jobId, text: 'The forum refused the read: try later.' })
    expect(blocker?.title).toContain('Match failed for')

    // Paused, it runs nothing, so it holds nothing up.
    await t.run((ctx) => ctx.db.patch(account._id, { paused: true }))
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).blockers).toEqual([])
    await t.run((ctx) => ctx.db.patch(account._id, { paused: false }))

    await t.run((ctx) => insertJob(ctx, account, { kind: 'match', minutesAgo: 1, status: 'done' }))
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).blockers).toEqual([])
  })

  it('marks a job a refusal failed as one, as it runs, and shows it', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    // Nothing reads a Reddit account's own items, so its match refuses with what the operator can do.
    const jobId = await t.run((ctx) => enqueueJob(ctx, { kind: 'match', accountId: account._id }))
    await t.finishAllScheduledFunctions(() => {})
    expect(await t.run((ctx) => ctx.db.get(jobId))).toMatchObject({ status: 'failed', refused: true })
    const [blocker] = (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
    expect(blocker).toMatchObject({ kind: 'job', jobId, title: 'Match failed for u/ada_automates' })
  })

  it('says when an account listens on a forum no reader can search, until it is paused', async () => {
    const t = setup()
    const account = await t.run((ctx) =>
      insertAccount(ctx, {
        platform: 'forum',
        forum: { name: 'community.zapier.com', origin: 'https://community.zapier.com', software: 'other' },
      })
    )
    const blockers = async () => (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
    expect(await blockers()).toEqual([
      {
        kind: 'unreadable',
        title: `${handleOf(account)} listens nowhere`,
        text: 'Stepradar cannot read threads to answer or learn from on community.zapier.com yet. Pause the account on its page, or add one on a forum Stepradar reads.',
        accountId: account._id,
      },
    ])
    await t.run((ctx) => ctx.db.patch(account._id, { paused: true }))
    expect(await blockers()).toEqual([])
  })

  it('says when the extension a Reddit account reads through is not connected, or has gone quiet', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    try {
      const t = setup()
      const account = await t.run(async (ctx) => {
        const account = await insertAccount(ctx, { platform: 'reddit' })
        await ctx.db.patch(account._id, { listensIn: ['n8n'] })
        return account
      })
      const kinds = async (now: number) => (await t.query(api.private.inbox.view, { now })).blockers.map((row) => row.title)
      expect(await kinds(Date.now())).toEqual(['The Chrome extension is not connected'])

      await t.run((ctx) => ctx.db.insert('extension', { tokenHash: 'h', createdAt: Date.now(), lastClaimAt: Date.now() }))
      expect(await kinds(Date.now())).toEqual([])
      expect(await kinds(Date.now() + 16 * 60_000)).toEqual(['The Chrome extension has gone quiet'])

      // Paused, its sweeps wait on nobody.
      await t.run((ctx) => ctx.db.patch(account._id, { paused: true }))
      expect(await kinds(Date.now() + 16 * 60_000)).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('needs the extension for an X or LinkedIn account, and asks it for no subreddit (ADR 0013)', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    try {
      const t = setup()
      await t.run((ctx) => insertAccount(ctx, { platform: 'x', handle: 'ada_builds' }))
      await t.run((ctx) => insertAccount(ctx, { platform: 'linkedin', handle: 'ada-lind' }))
      const blockers = async () => (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
      expect(await blockers()).toEqual([
        {
          kind: 'extension',
          title: 'The Chrome extension is not connected',
          text: '@ada_builds and in/ada-lind read X and LinkedIn through it, so nothing is read there yet. Make its token in Settings and paste it into the extension.',
        },
      ])
      await t.run((ctx) => ctx.db.insert('extension', { tokenHash: 'h', createdAt: Date.now(), lastClaimAt: Date.now() }))
      expect(await blockers()).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('says a Reddit account listens in no subreddit, until the operator saves one', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    try {
      const t = setup()
      const reddit = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
      await t.run((ctx) => insertAccount(ctx, { handle: 'ada_forum' }))
      await t.run((ctx) => ctx.db.insert('extension', { tokenHash: 'h', createdAt: Date.now(), lastClaimAt: Date.now() }))
      const blockers = async () => (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
      expect(await blockers()).toEqual([
        {
          kind: 'subreddits',
          title: 'u/ada_automates listens in no subreddit yet',
          text: 'Add the subreddits it listens in on its page. Until then the extension only searches Reddit for your product profile’s words.',
          accountId: reddit._id,
        },
      ])

      await t.mutation(api.private.accounts.setListensIn, { accountId: reddit._id, communities: ['r/n8n'] })
      expect(await blockers()).toEqual([])

      // Paused, or with replies off, it listens nowhere anyway.
      await t.mutation(api.private.accounts.setListensIn, { accountId: reddit._id, communities: [] })
      await t.run((ctx) => ctx.db.patch(reddit._id, { paused: true }))
      expect(await blockers()).toEqual([])
      await t.run((ctx) => ctx.db.patch(reddit._id, { paused: false, repliesPerDay: 0 }))
      expect(await blockers()).toEqual([])
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('asks for no subreddit in mock mode, where the mock reader stands in for the extension', async () => {
    const t = setup()
    await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    expect((await t.query(api.private.inbox.view, { now: Date.now() })).blockers).toEqual([])
  })
})
