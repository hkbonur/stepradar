import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { JOB_KINDS } from '@stepradar/shared'
import { ACTION_LIMIT_MS } from './core/jobs'
import { enqueueJob } from './jobs/queue'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const NOW = Date.UTC(2026, 9, 14, 12)
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

/** A listen job of the account's, running since `minutesAgo`, or queued then. */
function insertJob(ctx: MutationCtx, account: Doc<'accounts'>, status: 'running' | 'queued', minutesAgo: number): Promise<Id<'jobs'>> {
  const at = Date.now() - minutesAgo * MINUTE
  return ctx.db.insert('jobs', {
    kind: 'listen',
    role: 'researcher',
    status,
    accountId: account._id,
    attempts: status === 'running' ? 1 : 0,
    createdAt: at,
    ...(status === 'running' ? { startedAt: at } : {}),
  })
}

describe('a job its action outlived', () => {
  it('fails a job left running past the action limit, saying so, and leaves one still within it', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    const stuck = await t.run((ctx) => insertJob(ctx, account, 'running', 30))
    const working = await t.run((ctx) => insertJob(ctx, account, 'running', ACTION_LIMIT_MS / MINUTE - 1))
    const queued = await t.run((ctx) => insertJob(ctx, account, 'queued', 5))

    await t.mutation(internal.internal.upkeep.failStuckJobs, {})

    const status = async (id: Id<'jobs'>) => (await t.run((ctx) => ctx.db.get(id)))?.status
    expect(await t.run((ctx) => ctx.db.get(stuck))).toMatchObject({
      status: 'failed',
      refused: true,
      error: expect.stringContaining('10 minutes'),
      finishedAt: expect.any(Number),
    })
    expect(await status(working)).toBe('running')
    expect(await status(queued)).toBe('queued')
  })

  it('fails a job whose run never started, so the next writer can be queued, and never runs it after', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    const lost = await t.run((ctx) =>
      ctx.db.insert('jobs', {
        kind: 'write_replies',
        role: JOB_KINDS.write_replies.role,
        status: 'queued',
        accountId: account._id,
        attempts: 0,
        createdAt: Date.now() - 30 * MINUTE,
      })
    )

    await t.mutation(internal.internal.upkeep.failStuckJobs, {})

    expect(await t.run((ctx) => ctx.db.get(lost))).toMatchObject({
      status: 'failed',
      refused: true,
      error: expect.stringContaining('never did'),
    })
    // Its run, scheduled when it was queued, comes too late and leaves it failed.
    await t.action(internal.internal.dispatch.runJob, { jobId: lost })
    expect(await t.run((ctx) => ctx.db.get(lost))).toMatchObject({ status: 'failed', attempts: 0 })
    const next = await t.run((ctx) => enqueueJob(ctx, { kind: 'write_replies', accountId: account._id }))
    expect(next).not.toBe(lost)
  })

  it('shows the job it failed as a blocker, with what to do', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    const jobId = await t.run((ctx) => insertJob(ctx, account, 'running', 30))
    await t.mutation(internal.internal.upkeep.failStuckJobs, {})
    const [blocker] = (await t.query(api.private.inbox.view, { now: Date.now() })).blockers
    expect(blocker).toMatchObject({ kind: 'job', jobId, text: expect.stringContaining('the next run tries again') })
  })
})

/** A reply of the account's to a Reddit thread, a draft or posted. */
function insertReply(ctx: MutationCtx, account: Doc<'accounts'>, status: 'draft' | 'posted'): Promise<Id<'replies'>> {
  return ctx.db.insert('replies', {
    accountId: account._id,
    origin: 'search',
    inReplyTo: `t3_${status}`,
    thread: {
      url: `https://www.reddit.com/r/n8n/comments/${status}/`,
      title: 'Webhooks twice?',
      text: 'How do you keep a webhook from running twice?',
      postedAt: Date.now() - 20 * DAY,
      author: { handle: 'dana', name: 'dana' },
      reach: 40,
      community: 'n8n',
    },
    fit: HEARD_FIT,
    status,
    text: 'Cap the retries at three.',
    operatorAsked: false,
    heardAt: Date.now() - 20 * DAY,
    writtenAt: Date.now() - 20 * DAY,
    mock: true,
  })
}

type RequestFields = Pick<Doc<'requests'>, 'ask' | 'status'>

function insertRequest(ctx: MutationCtx, account: Doc<'accounts'>, daysAgo: number, fields: RequestFields): Promise<Id<'requests'>> {
  return ctx.db.insert('requests', { accountId: account._id, ...fields, createdAt: Date.now() - daysAgo * DAY })
}

const READ: Doc<'requests'>['ask'] = { kind: 'read_subreddit', subreddit: 'n8n', since: 0, limit: 10, known: [], rules: false }
const READ_DONE: Doc<'requests'>['status'] = { kind: 'answered', at: 0, answer: { kind: 'read_subreddit', posts: [], rules: null } }

function postOf(replyId: Id<'replies'>): Doc<'requests'>['ask'] {
  return { kind: 'post_reply', replyId, threadUrl: 'https://www.reddit.com/r/n8n/comments/x/', subreddit: 'n8n', text: 'Hi' }
}

function askSession(ctx: MutationCtx, daysAgo: number, status: Doc<'modelRequests'>['status']): Promise<Id<'modelRequests'>> {
  return ctx.db.insert('modelRequests', {
    purpose: 'judge a reply draft',
    system: '',
    prompt: 'Is it good?',
    schema: '{}',
    status,
    createdAt: Date.now() - daysAgo * DAY,
  })
}

describe('forgetting old requests', () => {
  it('deletes the requests and asks finished over 14 days ago, keeping what still waits and what a waiting draft shows', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const ids = await t.run(async (ctx) => {
      const draft = await insertReply(ctx, account, 'draft')
      const posted = await insertReply(ctx, account, 'posted')
      return {
        oldRead: await insertRequest(ctx, account, 15, { ask: READ, status: READ_DONE }),
        oldFailedRead: await insertRequest(ctx, account, 15, { ask: READ, status: { kind: 'failed', at: 0, error: 'Reddit was down' } }),
        recentRead: await insertRequest(ctx, account, 13, { ask: READ, status: READ_DONE }),
        oldQueued: await insertRequest(ctx, account, 15, { ask: READ, status: { kind: 'queued' } }),
        // The inbox still says why this draft's Submit failed.
        draftsPost: await insertRequest(ctx, account, 15, {
          ask: postOf(draft),
          status: { kind: 'failed', at: 0, error: 'Reddit refused it' },
        }),
        postedPost: await insertRequest(ctx, account, 15, {
          ask: postOf(posted),
          status: {
            kind: 'answered',
            at: 0,
            answer: { kind: 'post_reply', permalink: 'https://www.reddit.com/c', externalId: 't1_c', text: 'Hi', already: false },
          },
        }),
        oldAsk: await askSession(ctx, 15, { kind: 'answered', at: 0, output: '{}' }),
        oldQueuedAsk: await askSession(ctx, 15, { kind: 'queued' }),
        recentAsk: await askSession(ctx, 13, { kind: 'failed', at: 0, error: 'declined' }),
      }
    })

    await t.mutation(internal.internal.upkeep.prune, {})
    await t.finishAllScheduledFunctions(() => {})

    const left = await t.run(async (ctx) => [
      ...(await ctx.db.query('requests').collect()).map((row) => row._id),
      ...(await ctx.db.query('modelRequests').collect()).map((row) => row._id),
    ])
    expect(new Set(left)).toEqual(new Set([ids.recentRead, ids.oldQueued, ids.draftsPost, ids.recentAsk]))
  })

  it('goes on page by page past what it keeps', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await t.run(async (ctx) => {
      const draft = await insertReply(ctx, account, 'draft')
      for (let i = 0; i < 250; i++) {
        await insertRequest(ctx, account, 15, { ask: postOf(draft), status: { kind: 'failed', at: 0, error: 'Reddit refused it' } })
      }
      for (let i = 0; i < 250; i++) await insertRequest(ctx, account, 15, { ask: READ, status: READ_DONE })
      for (let i = 0; i < 250; i++) await askSession(ctx, 15, { kind: 'answered', at: 0, output: '{}' })
    })
    await t.mutation(internal.internal.upkeep.prune, {})
    await t.finishAllScheduledFunctions(() => {})
    const left = await t.run(async (ctx) => ({
      reads: (await ctx.db.query('requests').collect()).filter((row) => row.ask.kind === 'read_subreddit').length,
      posts: (await ctx.db.query('requests').collect()).filter((row) => row.ask.kind === 'post_reply').length,
      asks: (await ctx.db.query('modelRequests').collect()).length,
    }))
    expect(left).toEqual({ reads: 0, posts: 250, asks: 0 })
  })

  it('refuses to retry a job whose request was forgotten, saying the next run reads it again', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const jobId = await t.run(async (ctx) => {
      const requestId = await insertRequest(ctx, account, 15, { ask: READ, status: READ_DONE })
      const jobId = await ctx.db.insert('jobs', {
        kind: 'listen',
        role: 'researcher',
        status: 'failed',
        accountId: account._id,
        requestId,
        error: 'The classifier failed.',
        refused: true,
        attempts: 1,
        createdAt: Date.now() - 15 * DAY,
      })
      await ctx.db.delete(requestId)
      return jobId
    })
    await expect(t.mutation(api.private.jobs.retry, { jobId })).rejects.toThrow('the next run reads it again')
  })
})

/**
 * A finished job of the account's, queued `daysAgo` and `order` minutes, the
 * clock set there: a document's creation time only moves forward, so a test
 * inserts its jobs oldest first, from a clock set back before its accounts.
 */
async function insertFinishedJob(
  t: ReturnType<typeof setup>,
  account: Doc<'accounts'>,
  fields: { kind: 'listen' | 'match'; status: 'done' | 'failed'; daysAgo: number; order?: number }
): Promise<Id<'jobs'>> {
  const at = NOW - fields.daysAgo * DAY + (fields.order ?? 0) * MINUTE
  vi.setSystemTime(at)
  return t.run((ctx) =>
    ctx.db.insert('jobs', {
      kind: fields.kind,
      role: JOB_KINDS[fields.kind].role,
      status: fields.status,
      accountId: account._id,
      attempts: 1,
      createdAt: at,
      finishedAt: at,
    })
  )
}

describe('forgetting old jobs', () => {
  it("deletes the jobs finished over 30 days ago, keeping each account's newest ten of a kind that the inbox reads", async () => {
    const t = setup()
    vi.setSystemTime(NOW - 41 * DAY)
    const ada = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', handle: 'ada' }))
    const max = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', handle: 'max' }))
    const oldListens: Id<'jobs'>[] = []
    for (let order = 0; order < 15; order++)
      oldListens.push(await insertFinishedJob(t, ada, { kind: 'listen', status: 'done', daysAgo: 40, order }))
    // Ada's last match failed long ago, and the inbox still shows it.
    const oldMatch = await insertFinishedJob(t, ada, { kind: 'match', status: 'failed', daysAgo: 40, order: 20 })
    const maxListens: Id<'jobs'>[] = []
    for (let order = 30; order < 33; order++)
      maxListens.push(await insertFinishedJob(t, max, { kind: 'listen', status: 'done', daysAgo: 40, order }))
    const recentListen = await insertFinishedJob(t, ada, { kind: 'listen', status: 'done', daysAgo: 5 })
    vi.setSystemTime(NOW)

    await t.mutation(internal.internal.upkeep.prune, {})
    await t.finishAllScheduledFunctions(() => {})

    const left = await t.run(async (ctx) => (await ctx.db.query('jobs').collect()).map((job) => job._id))
    expect(new Set(left)).toEqual(new Set([...oldListens.slice(6), recentListen, oldMatch, ...maxListens]))
  })

  it('goes on page by page past what it keeps', async () => {
    const t = setup()
    vi.setSystemTime(NOW - 41 * DAY)
    // Each account's eleven jobs: the oldest is forgotten, the ten after it kept, more than a page of them.
    for (let i = 0; i < 25; i++) {
      const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', handle: `account_${i}` }))
      for (let order = 0; order < 11; order++)
        await insertFinishedJob(t, account, { kind: 'listen', status: 'done', daysAgo: 40, order: i * 11 + order })
    }
    vi.setSystemTime(NOW)
    await t.mutation(internal.internal.upkeep.prune, {})
    await t.finishAllScheduledFunctions(() => {})
    expect(await t.run(async (ctx) => (await ctx.db.query('jobs').collect()).length)).toBe(250)
  })
})
