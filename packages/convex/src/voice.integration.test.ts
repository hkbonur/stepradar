import {
  REPLIES_PER_DAY_DEFAULT,
  emptySponsorProfile,
  voiceEditProblems,
  voiceStats,
  type ImportedPost,
  type Voice,
} from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { DELETE_PAGE_SIZE, HISTORY_BEING_DELETED, historySummary } from './core/history'
import { enqueueJob } from './jobs/queue'
import { MOCK_HISTORY_SIZE, cannotRead, mockXHistory } from './providers/platforms'
import { setup } from '../test/setup'

const TIMEZONE = 'Europe/Oslo'
const HANDLE = 'xena.posts'
const NICHE = 'automation for small teams'
const PILLARS = ['n8n tutorials', 'AI agent workflows']

type Test = ReturnType<typeof setup>

/** A workspace and one account on X, inserted directly so the test owns every row it reads. */
async function xAccount(t: Test): Promise<Id<'accounts'>> {
  return t.run(async (ctx) => {
    const workspaceId = await ctx.db.insert('workspaces', {
      name: 'Test',
      sponsorName: 'Formstep',
      sponsorUrl: 'https://formstep.io',
      sponsorPitch: 'Forms that workflows and AI agents send to one customer; the answers come back into the flow.',
      sponsorProfile: emptySponsorProfile(),
      appUrl: 'http://localhost:3300',
    })
    return ctx.db.insert('accounts', {
      workspaceId,
      name: 'Xena Posts',
      handle: HANDLE,
      niche: NICHE,
      tone: 'plain',
      bio: 'One automation a day.',
      bible: 'Xena says the point first.',
      affiliationLine: "I'm building Formstep, so take this with salt.",
      pillars: PILLARS,
      platform: 'x',
      sponsorDial: 0.5,
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
      paused: false,
      timezone: TIMEZONE,
      createdAt: Date.now(),
    })
  })
}

/** Queues a backend job the way the studio does and runs it to the end; returns the finished job. */
async function runJob(t: Test, kind: 'import_history' | 'learn_voice', accountId: Id<'accounts'>): Promise<Doc<'jobs'>> {
  const jobId = await t.run((ctx) => enqueueJob(ctx, { kind, accountId }))
  await t.finishAllScheduledFunctions(() => {})
  const job = await t.run((ctx) => ctx.db.get(jobId))
  if (!job) throw new Error(`job ${jobId} is gone`)
  return job
}

async function accountPostsOf(t: Test, accountId: Id<'accounts'>): Promise<Doc<'accountPosts'>[]> {
  return t.run((ctx) =>
    ctx.db
      .query('accountPosts')
      .withIndex('by_account_posted', (q) => q.eq('accountId', accountId))
      .collect()
  )
}

async function accountOf(t: Test, accountId: Id<'accounts'>): Promise<Doc<'accounts'>> {
  const account = await t.run((ctx) => ctx.db.get(accountId))
  if (!account) throw new Error(`account ${accountId} is gone`)
  return account
}

function engagement(post: Doc<'accountPosts'>): number {
  return post.likes + post.reposts
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('taking over an X account', () => {
  it('import_history in mock mode inserts 40 posts once; a second run adds none', async () => {
    const t = setup()
    const accountId = await xAccount(t)

    const first = await runJob(t, 'import_history', accountId)
    expect(first.status).toBe('done')
    expect(first.result).toEqual({ added: MOCK_HISTORY_SIZE, skipped: 0 })
    const rows = await accountPostsOf(t, accountId)
    expect(MOCK_HISTORY_SIZE).toBe(40)
    expect(rows.length).toBe(40)
    expect(rows.every((row) => row.source === 'mock' && !row.example)).toBe(true)
    expect(new Set(rows.map((row) => row.externalId)).size).toBe(40)
    // Deterministic per handle: the same ids, parts and counts the timeline serves on its own.
    const served = mockXHistory({ handle: HANDLE, since: 0, niche: NICHE, pillars: PILLARS, now: Date.now() })
    expect(rows.map((row) => [row.externalId, row.parts, row.likes]).sort()).toEqual(
      served.map((post) => [post.externalId, post.parts, post.likes]).sort()
    )
    // A plausible account: mostly originals, a few replies, some threads, and enough to learn from.
    expect(rows.filter((row) => row.isReply).length).toBeGreaterThan(0)
    expect(rows.filter((row) => !row.isReply).length).toBeGreaterThanOrEqual(30)
    expect(rows.some((row) => row.parts.length > 1)).toBe(true)

    const second = await runJob(t, 'import_history', accountId)
    expect(second.status).toBe('done')
    expect(second.result).toEqual({ added: 0, skipped: 40 })
    expect((await accountPostsOf(t, accountId)).length).toBe(40)
  })

  it('import_history in real mode fails the job by name, since no X reader reads its posts yet', async () => {
    const t = setup()
    const accountId = await xAccount(t)
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const job = await runJob(t, 'import_history', accountId)
    expect(job.status).toBe('failed')
    expect(job.error).toBe(cannotRead({ platform: 'x' }, 'activity'))
    expect((await accountPostsOf(t, accountId)).length).toBe(0)
  })

  it('learn_voice in mock mode writes a voice whose length mix is the counted one and marks 5 examples', async () => {
    const t = setup()
    const accountId = await xAccount(t)

    // Nothing imported: the analyst refuses in words the operator reads.
    const empty = await runJob(t, 'learn_voice', accountId)
    expect(empty.status).toBe('failed')
    expect(empty.error).toBe('Import at least 10 posts first; there are 0.')

    await runJob(t, 'import_history', accountId)
    const rows = await accountPostsOf(t, accountId)
    // An earlier mark the analyst does not pick: learning again replaces every mark.
    const quiet = [...rows].filter((row) => !row.isReply).sort((a, b) => engagement(a) - engagement(b))[0]
    if (!quiet) throw new Error('the mock history has no originals')
    await t.run((ctx) => ctx.db.patch(quiet._id, { example: true }))

    const job = await runJob(t, 'learn_voice', accountId)
    expect(job.status).toBe('done')
    const { voice } = await accountOf(t, accountId)
    if (!voice) throw new Error('learn_voice wrote no voice')
    const stats = voiceStats(rows)
    expect(voice.lengthMix).toEqual(stats.lengthMix)
    expect(voice.emoji).toBe(stats.emoji)
    expect(voice.hashtags).toBe(stats.hashtags)
    expect(voice.sampleSize).toBe(rows.filter((row) => !row.isReply).length)
    expect(voice.learnedAt).toBeGreaterThan(0)
    // The majority language of the originals, and a summary and traits the operator could have typed.
    expect(voice.language).toBe('en')
    expect(voiceEditProblems(voice)).toEqual([])
    expect(voice.summary).toContain('plain')

    // The five originals with the most likes plus reposts, and only those.
    const after = await accountPostsOf(t, accountId)
    const examples = after.filter((row) => row.example)
    expect(examples.length).toBe(5)
    expect(examples.every((row) => !row.isReply)).toBe(true)
    const weakestExample = Math.min(...examples.map(engagement))
    const strongestOther = Math.max(...after.filter((row) => !row.example && !row.isReply).map(engagement))
    expect(weakestExample).toBeGreaterThanOrEqual(strongestOther)
    expect(examples.some((row) => row._id === quiet._id)).toBe(false)
  })

  it('deletes a history bigger than a page one page at a time, and imports and learning wait until it is gone', async () => {
    // Fake timers hold the scheduled pages back, so the test reads the history between them.
    vi.useFakeTimers()
    const t = setup()
    const accountId = await xAccount(t)
    const now = Date.now()
    const bulk = (count: number, prefix: string): ImportedPost[] =>
      Array.from({ length: count }, (_, index) => ({
        externalId: `${prefix}-${index}`,
        parts: [`Post ${index} about n8n.`],
        postedAt: now - index * 60_000,
        likes: index % 50,
        reposts: index % 3,
        replies: 0,
        // One in ten is a reply to someone else.
        parentId: index % 10 === 0 ? `someone-${index}` : null,
        url: null,
        community: null,
        lang: 'en',
      }))
    const posts = bulk(DELETE_PAGE_SIZE + 120, 'bulk')
    for (const batch of [posts.slice(0, DELETE_PAGE_SIZE), posts.slice(DELETE_PAGE_SIZE)]) {
      await t.mutation(api.private.history.importPosts, { accountId, source: 'archive', posts: batch })
    }
    const imported = await t.query(api.private.history.history, { accountId, limit: 1 })
    expect(imported.totals).toEqual({
      count: DELETE_PAGE_SIZE + 120,
      originals: DELETE_PAGE_SIZE + 120 - 62,
      replies: 62,
      bySource: { archive: DELETE_PAGE_SIZE + 120, paste: 0, api: 0, mock: 0 },
    })
    // The top posts are read through the engagement index: most likes plus reposts first, the newest among equals, no replies.
    const top = await t.query(api.private.history.topPosts, { accountId, limit: 5 })
    const expected = posts
      .filter((post) => post.parentId === null)
      .sort((a, b) => b.likes + b.reposts - (a.likes + a.reposts) || b.postedAt - a.postedAt)
      .slice(0, 5)
    expect(top.map((post) => post.externalId)).toEqual(expected.map((post) => post.externalId))
    const learned: Voice = {
      language: 'en',
      summary: 'Short posts.',
      traits: ['Short'],
      lengthMix: { short: 1, medium: 0, long: 0 },
      emoji: 'never',
      hashtags: 'never',
      sampleSize: 558,
      learnedAt: now,
    }
    await t.run((ctx) => ctx.db.patch(accountId, { voice: learned }))

    // The first page goes at once; the rest is left for the scheduled pages, and the history says so.
    expect(await t.mutation(api.private.history.clearHistory, { accountId })).toEqual({ deleted: DELETE_PAGE_SIZE, more: true })
    const during = await t.query(api.private.history.history, { accountId, limit: 1 })
    expect(during.clearing).toBe(true)
    expect(during.totals.count).toBe(120)
    expect(during.totals.originals + during.totals.replies).toBe(120)
    // A post imported now would be deleted with the rest, and a voice learned now would be cleared.
    await expect(t.mutation(api.private.history.importPosts, { accountId, source: 'paste', posts: bulk(1, 'late') })).rejects.toThrow(
      HISTORY_BEING_DELETED
    )
    await expect(t.mutation(api.private.history.learnVoice, { accountId })).rejects.toThrow(HISTORY_BEING_DELETED)
    // The voice goes with the last page, not the first.
    expect((await accountOf(t, accountId)).voice).toEqual(learned)

    await t.finishAllScheduledFunctions(vi.runAllTimers)
    const after = await t.query(api.private.history.history, { accountId, limit: 1 })
    expect(after).toEqual({
      posts: [],
      totals: { count: 0, originals: 0, replies: 0, bySource: { archive: 0, paste: 0, api: 0, mock: 0 } },
      clearing: false,
    })
    expect(await accountPostsOf(t, accountId)).toEqual([])
    expect((await accountOf(t, accountId)).voice).toBeUndefined()
    expect(await t.run((ctx) => historySummary(ctx, accountId))).toEqual({ posts: 0, examples: 0 })
  })
})
