import { DAY_MS, staleAt } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

/**
 * Ranked threads (ADR 0018): the Reddit threads a backlink pass's search of
 * Google shows are read once and heard by the listener, however old. In mock
 * mode the first search's fourth result is a year-old Reddit thread
 * (providers/backlinks/mock.ts), read at once (providers/platforms/mock/ranked.ts).
 */

type Test = ReturnType<typeof setup>

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-05T09:00:00Z'), toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

const INTAKE = 'client intake forms'

/** A workspace with one Reddit account and one backlink search. */
async function redditWorkspace(t: Test): Promise<Doc<'accounts'>> {
  const account = await t.run(async (ctx) => {
    const inserted = await insertAccount(ctx, { platform: 'reddit' })
    await ctx.db.patch(inserted.workspaceId, { sponsorProfile: { competitors: ['Tally'], searchTerms: ['intake forms'] } })
    // The mock classifier keeps a thread that shares a word with the niche.
    await ctx.db.patch(inserted._id, { niche: INTAKE })
    return { ...inserted, niche: INTAKE }
  })
  await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
  return account
}

async function findBacklinks(t: Test): Promise<void> {
  await t.mutation(api.private.backlinks.find, {})
  await t.finishAllScheduledFunctions(() => {})
}

const rows = (t: Test) => t.run(async (ctx) => ctx.db.query('rankedThreads').collect())
const replies = (t: Test) => t.run(async (ctx) => ctx.db.query('replies').collect())
const reads = (t: Test) =>
  t.run(async (ctx) => (await ctx.db.query('requests').collect()).filter((request) => request.ask.kind === 'read_threads'))

describe('ranked threads (ADR 0018)', () => {
  it('keeps the Reddit thread Google showed, never as a backlink, and drafts a reply that may name the sponsor', async () => {
    const t = setup()
    const account = await redditWorkspace(t)
    await findBacklinks(t)
    const [row] = await rows(t)
    expect(row).toMatchObject({ externalId: 't3_mockrank1', google: { position: 4, query: 'best intake forms tools' } })
    const backlinks = await t.run(async (ctx) => ctx.db.query('backlinks').collect())
    expect(backlinks.some((backlink) => backlink.host.endsWith('reddit.com'))).toBe(false)
    const [reply] = await replies(t)
    expect(reply).toMatchObject({
      accountId: account._id,
      origin: 'ranked',
      inReplyTo: 't3_mockrank1',
      google: { position: 4, query: 'best intake forms tools' },
      status: 'draft',
    })
    // A ranked thread's readers come from Google looking for a tool, so the dial leaves it alone (core/disclosure.ts).
    expect(reply?.text).toContain(account.affiliationLine)
  })

  it('reads a ranked thread once, however many passes show it', async () => {
    const t = setup()
    await redditWorkspace(t)
    await findBacklinks(t)
    vi.advanceTimersByTime(8 * DAY_MS)
    await findBacklinks(t)
    expect(await rows(t)).toHaveLength(1)
    expect(await reads(t)).toHaveLength(1)
  })

  it('waits, unread, while no Reddit account answers, and is read by the pass after one is added', async () => {
    const t = setup()
    const forum = await t.run(async (ctx) => insertAccount(ctx))
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
    await findBacklinks(t)
    expect((await rows(t)).map((row) => row.requestId)).toEqual([null])
    await t.run(async (ctx) => {
      const { _id, _creationTime, forum: _forum, ...fields } = forum
      await ctx.db.insert('accounts', { ...fields, platform: 'reddit', handle: 'ada_r', niche: INTAKE })
    })
    vi.advanceTimersByTime(8 * DAY_MS)
    await findBacklinks(t)
    expect(await reads(t)).toHaveLength(1)
  })

  it('forgets the threads the extension could not read, so a later pass asks again', async () => {
    const t = setup()
    await redditWorkspace(t)
    await findBacklinks(t)
    const [read] = await reads(t)
    if (read === undefined) throw new Error('asked to read no ranked thread')
    await t.run(async (ctx) => {
      await ctx.db.patch(read._id, { status: { kind: 'claimed', at: Date.now() } })
    })
    await t.mutation(internal.internal.extension.fail, { requestId: read._id, error: 'Sign in to Reddit in this Chrome first.' })
    expect(await rows(t)).toEqual([])
  })

  it('stays worth answering a week from when it was heard, whatever its age', async () => {
    const t = setup()
    await redditWorkspace(t)
    await findBacklinks(t)
    const [reply] = await replies(t)
    if (reply === undefined) throw new Error('drafted no reply')
    expect(reply.thread.postedAt).toBeLessThan(Date.now() - 300 * DAY_MS)
    expect(staleAt(reply)).toBe(reply.heardAt + 7 * DAY_MS)
  })
})
