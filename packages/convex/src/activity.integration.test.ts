import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { instantAt } from './core/dates'
import { NO_SESSION_REFUSAL } from './core/model'
import { TIMEZONE, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const HOUR = 3_600_000
const NOW = instantAt('2026-10-14', 18, TIMEZONE)
const SINCE = instantAt('2026-10-14', 0, TIMEZONE)

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

type JobFields = Pick<Doc<'jobs'>, 'kind' | 'status'> & Partial<Pick<Doc<'jobs'>, 'result' | 'error' | 'startedAt' | 'finishedAt'>>

function insertJob(ctx: MutationCtx, account: Doc<'accounts'>, fields: JobFields): Promise<Id<'jobs'>> {
  return ctx.db.insert('jobs', {
    role: fields.kind === 'write_replies' ? 'writer' : fields.kind === 'match' ? 'analyst' : 'researcher',
    accountId: account._id,
    attempts: 1,
    createdAt: (fields.finishedAt ?? NOW) - 60_000,
    ...fields,
  })
}

const sweep = (read: number, kept: number) => ({ read, kept, dropped: read - kept, stale: 0, switchers: 0, rulesUnread: [] })

/** Each line in words, its strong parts marked, as the operator reads it. */
function words(line: { parts: { text: string; strong?: true }[] }): string {
  return line.parts.map((part) => (part.strong === true ? `**${part.text}**` : part.text)).join('')
}

describe('activity', () => {
  it('folds quiet sweeps in a row into one line and lets the one that kept someone stand alone', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      await insertJob(ctx, account, { kind: 'listen', status: 'done', result: sweep(5, 0), finishedAt: NOW - 4 * HOUR })
      await insertJob(ctx, account, { kind: 'listen', status: 'done', result: sweep(7, 0), finishedAt: NOW - 3 * HOUR })
      await insertJob(ctx, account, { kind: 'listen', status: 'done', result: sweep(9, 1), finishedAt: NOW - 2 * HOUR })
      await insertJob(ctx, account, { kind: 'listen', status: 'done', result: sweep(4, 0), finishedAt: NOW - HOUR })
    })
    const view = await t.query(api.private.activity.view, { since: SINCE, now: NOW })
    expect(view.lines.map((line) => [line.tone, words(line)])).toEqual([
      ['done', 'Looked for @ada_automates on n8n Community in 1 place: read 4 threads, kept 0'],
      ['kept', 'Looked for @ada_automates on n8n Community in 1 place: read 9 threads, **kept 1 in n8n Community**'],
      ['done', 'Looked for @ada_automates on n8n Community 2 times in 2 places: read 12 threads, kept 0'],
    ])
    expect(view.totals).toEqual({ read: 25, kept: 1, drafts: 0 })
  })

  it('says every job that waited for Claude Code in one amber line, and a failure of its own in red with its error', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      await insertJob(ctx, account, { kind: 'listen', status: 'failed', error: NO_SESSION_REFUSAL, finishedAt: NOW - 3 * HOUR })
      await insertJob(ctx, account, { kind: 'write_replies', status: 'failed', error: NO_SESSION_REFUSAL, finishedAt: NOW - 2 * HOUR })
      await insertJob(ctx, account, { kind: 'write_replies', status: 'failed', error: 'The forum answered 503.', finishedAt: NOW - HOUR })
    })
    const view = await t.query(api.private.activity.view, { since: SINCE, now: NOW })
    expect(view.lines.map((line) => [line.tone, words(line), line.note])).toEqual([
      ['failed', 'Writing replies for @ada_automates on n8n Community failed', 'The forum answered 503.'],
      ['waits', '2 jobs waited for Claude Code and did nothing', NO_SESSION_REFUSAL],
    ])
  })

  it('says what the writer wrote, a match that found a post, the comments read and a competitor community read', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      await insertJob(ctx, account, {
        kind: 'write_replies',
        status: 'done',
        result: { drafts: 2, skipped: 1, briefed: 0 },
        finishedAt: NOW - 5 * HOUR,
      })
      await insertJob(ctx, account, {
        kind: 'match',
        status: 'done',
        result: { replies: 0, stored: 0, answered: 0 },
        finishedAt: NOW - 4 * HOUR,
      })
      await insertJob(ctx, account, {
        kind: 'match',
        status: 'done',
        result: { replies: 1, stored: 1, answered: 0 },
        finishedAt: NOW - 3 * HOUR,
      })
      await insertJob(ctx, account, {
        kind: 'poll_comments',
        status: 'done',
        result: { comments: 2, drafting: null },
        finishedAt: NOW - 2 * HOUR,
      })
      await insertJob(ctx, account, {
        kind: 'poll_comments',
        status: 'done',
        result: { comments: 1, drafting: null },
        finishedAt: NOW - HOUR,
      })
      await ctx.db.insert('competitorCommunities', {
        workspaceId: account.workspaceId,
        site: 'typeform_community',
        enabled: true,
        lastPass: { kind: 'read', at: NOW - 30 * 60_000, read: 20, kept: 1 },
      })
    })
    const view = await t.query(api.private.activity.view, { since: SINCE, now: NOW })
    expect(view.lines.map((line) => [line.tone, words(line)])).toEqual([
      ['kept', 'Read 20 questions on Typeform Community, **1 switcher**'],
      ['done', "Read the comments under @ada_automates on n8n Community's posts 2 times: **3 comments**"],
      ['kept', '**Found 1 reply @ada_automates on n8n Community posted** and matched each to its draft'],
      ['kept', '**Wrote 2 reply drafts for @ada_automates on n8n Community**; the judge let go of 1'],
    ])
    expect(view.totals.drafts).toBe(2)
  })

  it('says what runs now and when the next look comes, from the minute most sweeps started at', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      // The cron's sweeps start at :15; a Listen now at :40 is off its rhythm.
      for (const hoursAgo of [4, 3, 2, 1]) {
        const finishedAt = NOW - hoursAgo * HOUR + 15 * 60_000 + 30_000
        await ctx.db.insert('jobs', {
          kind: 'listen',
          role: 'researcher',
          status: 'done',
          accountId: account._id,
          attempts: 1,
          result: sweep(1, 0),
          createdAt: NOW - hoursAgo * HOUR + 15 * 60_000,
          finishedAt,
        })
      }
      await ctx.db.insert('jobs', {
        kind: 'listen',
        role: 'researcher',
        status: 'done',
        accountId: account._id,
        attempts: 1,
        result: sweep(1, 0),
        createdAt: NOW - HOUR + 40 * 60_000,
        finishedAt: NOW - HOUR + 40 * 60_000 + 30_000,
      })
      await insertJob(ctx, account, { kind: 'write_replies', status: 'running', startedAt: NOW - 60_000 })
    })
    const view = await t.query(api.private.activity.view, { since: SINCE, now: NOW })
    expect(view.state).toBe('working')
    expect(view.now.map((line) => [line.tone, line.text])).toEqual([['working', 'Writing replies for @ada_automates on n8n Community']])
    expect(view.next).toEqual([
      { key: 'listen', text: 'Look again for @ada_automates on n8n Community', when: { kind: 'at', at: NOW + 15 * 60_000 } },
    ])
  })

  it('names the subreddit a Reddit sweep kept someone in, from the request the extension answered', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      const requestId = await ctx.db.insert('requests', {
        accountId: account._id,
        ask: { kind: 'read_subreddit', subreddit: 'n8n', since: NOW - 2 * HOUR, limit: 25, known: [], rules: false },
        status: { kind: 'failed', at: NOW - HOUR, error: 'kept only for its ask' },
        createdAt: NOW - HOUR - 60_000,
      })
      await ctx.db.insert('jobs', {
        kind: 'listen',
        role: 'researcher',
        status: 'done',
        accountId: account._id,
        attempts: 1,
        result: sweep(26, 1),
        requestId,
        createdAt: NOW - HOUR,
        finishedAt: NOW - HOUR + 30_000,
      })
    })
    const view = await t.query(api.private.activity.view, { since: SINCE, now: NOW })
    expect(view.lines.map(words)).toEqual(['Looked for u/ada_automates in 1 place: read 26 threads, **kept 1 in r/n8n**'])
  })

  it('shows what the extension holds now, and not a claim it held past the claim window', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      const ask = (subreddit: string) => ({
        kind: 'read_subreddit' as const,
        subreddit,
        since: NOW - HOUR,
        limit: 25,
        known: [],
        rules: false,
      })
      await ctx.db.insert('requests', {
        accountId: account._id,
        ask: ask('n8n'),
        status: { kind: 'claimed', at: NOW - 2 * 60_000 },
        createdAt: NOW - 3 * 60_000,
      })
      await ctx.db.insert('requests', {
        accountId: account._id,
        ask: ask('nocode'),
        status: { kind: 'claimed', at: NOW - 30 * 60_000 },
        createdAt: NOW - 31 * 60_000,
      })
    })
    const view = await t.query(api.private.activity.view, { since: SINCE, now: NOW })
    expect(view.now.map((line) => [line.tone, line.text])).toEqual([['working', 'The extension is reading r/n8n for u/ada_automates']])
  })
})
