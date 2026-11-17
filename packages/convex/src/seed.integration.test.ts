import { REPLIES_PER_DAY_DEFAULT, VOICE_EXAMPLES_MAX, parsePastedPosts, parseXArchive, type ImportedPost } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { historySummary } from './core/history'
import { setup } from '../test/setup'

const TIMEZONE = 'Europe/Oslo'

afterEach(() => {
  vi.useRealTimers()
})

describe('the demo seed', () => {
  it('fills Today with drafts, a comment with its answer and a switcher, writes the thread it heard, and resets to nothing', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    // Run again on a seeded backend: the demo is there already, so nothing is added.
    await t.mutation(internal.internal.seed.run, {})
    await t.finishAllScheduledFunctions(() => {})
    const today = await t.query(api.private.today.view, { now: Date.now() })
    expect(today.comments.total).toBe(1)
    expect(today.comments.shown[0]?.answer.kind).toBe('draft')
    expect(today.switchers.total).toBe(1)
    // Ada's four drafts, and the thread Max heard, which the writer drafted on first run.
    expect(today.drafts.total).toBe(5)
    const ada = await seededAda(t)
    expect((await t.query(api.private.memory.list, { accountId: ada._id }))?.map((entry) => entry.kind).sort()).toEqual([
      'fact',
      'rule',
      'rule',
    ])

    expect((await t.mutation(internal.internal.seed.reset, {})).deleted).toBeGreaterThan(0)
    expect(await t.query(api.private.accounts.list, {})).toEqual([])
    await t.mutation(internal.internal.seed.run, {})
    expect(await t.query(api.private.accounts.list, {})).toHaveLength(3)
  })

  it('shows an account as working while one of its jobs is queued or running', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    await t.finishAllScheduledFunctions(() => {})
    const accountId = await t.mutation(api.private.accounts.create, newAccount)
    expect((await t.query(api.private.accounts.list, {})).find((account) => account._id === accountId)?.working).toBe(false)
    await t.mutation(api.private.replies.listenNow, { accountId })
    const queued = await t.query(api.private.accounts.list, {})
    expect(queued.find((account) => account._id === accountId)).toMatchObject({ working: true })
    await t.finishAllScheduledFunctions(() => {})
    const idle = await t.query(api.private.accounts.list, {})
    expect(idle.find((account) => account._id === accountId)?.working).toBe(false)
  })
})

/** Taking over an X account: its history, and the voice the writer reads. */
describe('taking over an X account', () => {
  it('imports an archive and a paste once each', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    const archive = parseXArchive(JSON.stringify(archiveOf(3, 1)))
    const accountId = await t.mutation(api.private.accounts.create, newAccount)
    const importPosts = (source: 'archive' | 'paste', posts: ImportedPost[]) =>
      t.mutation(api.private.history.importPosts, { accountId, source, posts })
    expect(await importPosts('archive', archive)).toEqual({ added: 4, skipped: 0 })
    // The same archive again adds nothing: posts are matched by their X id.
    expect(await importPosts('archive', archive)).toEqual({ added: 0, skipped: 4 })
    // A paste matches by a hash of the text, so a post pasted twice, in one batch or two, is stored once.
    const pasted = parsePastedPosts('Pasted one.\n---\nPasted two.\n---\nPasted one.')
    expect(await importPosts('paste', pasted)).toEqual({ added: 2, skipped: 1 })
    expect(await importPosts('paste', parsePastedPosts('Pasted two.'))).toEqual({ added: 0, skipped: 1 })

    const history = await t.query(api.private.history.history, { accountId, limit: 2 })
    expect(history.totals).toEqual({ count: 6, originals: 5, replies: 1, bySource: { archive: 4, paste: 2, api: 0, mock: 0 } })
    expect(history.posts.length).toBe(2)
    expect(history.posts[0]?.postedAt).toBeGreaterThanOrEqual(history.posts[1]?.postedAt ?? Number.POSITIVE_INFINITY)
    // X could not tell the language of a pasted post, so the row has none.
    const stored = await t.run((ctx) =>
      ctx.db
        .query('accountPosts')
        .withIndex('by_account_posted', (q) => q.eq('accountId', accountId))
        .collect()
    )
    expect(stored.filter((post) => post.source === 'paste').map((post) => post.lang)).toEqual([undefined, undefined])
    expect(stored.filter((post) => post.source === 'archive').map((post) => post.lang)).toEqual(['en', 'en', 'en', 'en'])
    expect(stored.some((post) => post.example)).toBe(false)
    // The self-thread is one row, root first.
    expect(stored.find((post) => post.externalId === '100')?.parts).toEqual(['Original 1.', 'The second part of the first thread.'])

    const tooMany = Array.from({ length: 501 }, (_, index) => ({ ...pasted[0]!, externalId: `bulk-${index}` }))
    await expect(importPosts('paste', tooMany)).rejects.toThrow('Import at most 500 posts at a time.')

    // Import from X is the researcher's job; the mutation only queues it.
    const jobId = await t.mutation(api.private.history.importHistory, { accountId })
    const job = await t.run((ctx) => ctx.db.get(jobId))
    expect(job).toMatchObject({ kind: 'import_history', role: 'researcher', accountId })
  })

  it('learns a voice only from enough originals, and says how many there are', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    const accountId = await t.mutation(api.private.accounts.create, newAccount)
    // Three originals and two replies: replies are not the account's own voice, so there are three.
    await t.mutation(api.private.history.importPosts, {
      accountId,
      source: 'archive',
      posts: parseXArchive(JSON.stringify(archiveOf(3, 2))),
    })
    await expect(t.mutation(api.private.history.learnVoice, { accountId })).rejects.toThrow('Import at least 10 posts first; there are 3.')

    await t.mutation(api.private.history.importPosts, {
      accountId,
      source: 'paste',
      posts: parsePastedPosts(Array.from({ length: 7 }, (_, index) => `Pasted post ${index + 1}.`).join('\n---\n')),
    })
    const jobId = await t.mutation(api.private.history.learnVoice, { accountId })
    const job = await t.run((ctx) => ctx.db.get(jobId))
    expect(job).toMatchObject({ kind: 'learn_voice', role: 'analyst', accountId })
  })

  it('shows the seeded voice and lets the operator edit its words, never its counts', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    const ada = await seededAda(t)
    const learned = ada.voice
    if (!learned) throw new Error('the seed has no voice for Ada')
    expect(await t.run((ctx) => historySummary(ctx, ada._id))).toEqual({ posts: 40, examples: 5 })
    expect(learned).toMatchObject({ language: 'en', sampleSize: 36, emoji: 'rare', hashtags: 'rare' })

    const updateVoice = (edit: { language: string; summary: string; traits: string[] }) =>
      t.mutation(api.private.history.updateVoice, { accountId: ada._id, ...edit })
    const edit = { language: ' nb ', summary: ' Rolig og presis. ', traits: ['Short sentences', ' Lists in threads '] }
    await updateVoice(edit)
    const voiceOfAda = async () => (await t.run((ctx) => ctx.db.get(ada._id)))?.voice
    const edited = await voiceOfAda()
    expect(edited).toEqual({
      ...learned,
      language: 'nb',
      summary: 'Rolig og presis.',
      traits: ['Short sentences', 'Lists in threads'],
    })

    await expect(updateVoice({ ...edit, language: '  ' })).rejects.toThrow('The language is empty.')
    await expect(updateVoice({ ...edit, language: 'not a tag' })).rejects.toThrow('"not a tag" is not a language tag such as en, nb or tr.')
    await expect(updateVoice({ ...edit, summary: '' })).rejects.toThrow('The summary is empty.')
    await expect(updateVoice({ ...edit, traits: [] })).rejects.toThrow('A voice has 1 to 8 traits.')
    await expect(updateVoice({ ...edit, traits: Array.from({ length: 9 }, (_, index) => `Trait ${index}`) })).rejects.toThrow(
      'A voice has 1 to 8 traits.'
    )
    await expect(updateVoice({ ...edit, traits: ['Fine', ' '] })).rejects.toThrow('Trait 2 is empty.')
    expect(await voiceOfAda()).toEqual(edited)

    // An account whose voice was never learned has nothing to edit.
    const accountId = await t.mutation(api.private.accounts.create, newAccount)
    await expect(t.mutation(api.private.history.updateVoice, { accountId, ...edit })).rejects.toThrow(
      'Learn the voice first; there is nothing to edit yet.'
    )
  })

  it('keeps at most eight examples, shows them first, and clears them with the history', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    const ada = await seededAda(t)
    const top: Doc<'accountPosts'>[] = await t.query(api.private.history.topPosts, { accountId: ada._id, limit: 10 })
    const examples = top.filter((post) => post.example)
    expect(examples.length).toBe(5)
    // Examples first, then the other originals by likes plus reposts; no reply is a candidate.
    expect(top.slice(0, 5).every((post) => post.example)).toBe(true)
    expect(top.length).toBe(15)
    expect(top.some((post) => post.isReply)).toBe(false)
    const others = top.slice(5).map((post) => post.likes + post.reposts)
    expect(others).toEqual([...others].sort((a, b) => b - a))

    const candidates = top.slice(5)
    const setExample = (accountPostId: Id<'accountPosts'>, example: boolean) =>
      t.mutation(api.private.history.setExample, { accountPostId, example })
    for (const post of candidates.slice(0, VOICE_EXAMPLES_MAX - 5)) await setExample(post._id, true)
    const ninth = candidates[VOICE_EXAMPLES_MAX - 5]
    if (!ninth) throw new Error('not enough top posts')
    await expect(setExample(ninth._id, true)).rejects.toThrow('A voice keeps at most 8 example posts; unmark one first.')
    // Marking one that already is an example changes nothing and is not refused.
    await setExample(candidates[0]!._id, true)
    await setExample(examples[0]!._id, false)
    await setExample(ninth._id, true)
    expect(await t.run((ctx) => historySummary(ctx, ada._id))).toEqual({ posts: 40, examples: 8 })

    expect(await t.mutation(api.private.history.clearHistory, { accountId: ada._id })).toEqual({ deleted: 40, more: false })
    expect((await t.run((ctx) => ctx.db.get(ada._id)))?.voice).toBeUndefined()
    expect(await t.run((ctx) => historySummary(ctx, ada._id))).toEqual({ posts: 0, examples: 0 })
    expect((await t.query(api.private.history.history, { accountId: ada._id, limit: 10 })).totals.count).toBe(0)
  })
})

/**
 * A tweets.js with `originals` posts of the account's own, the first of them
 * a two-part self-thread, and `replies` replies to posts outside the file.
 */
function archiveOf(originals: number, replies: number) {
  const day = Date.UTC(2026, 8, 1)
  const item = (id: string, text: string, offsetHours: number, replyTo?: string) => ({
    tweet: {
      id_str: id,
      full_text: text,
      created_at: new Date(day + offsetHours * 3_600_000)
        .toUTCString()
        .replace(/^(\w+), (\d+) (\w+) (\d+) (\S+) GMT$/, '$1 $3 $2 $5 +0000 $4'),
      favorite_count: String(10 * offsetHours),
      retweet_count: '1',
      ...(replyTo === undefined ? {} : { in_reply_to_status_id_str: replyTo }),
      lang: 'en',
    },
  })
  return [
    ...Array.from({ length: originals }, (_, index) => item(`${100 + index}`, `Original ${index + 1}.`, index + 1)),
    item('199', 'The second part of the first thread.', 1.5, '100'),
    ...Array.from({ length: replies }, (_, index) => item(`${300 + index}`, `@someone Reply ${index + 1}.`, 20 + index, `9${index}`)),
    item('400', 'RT @someone: not the account’s words', 30),
  ]
}

/** An account the tests create, on X. */
const newAccount = {
  name: 'Iris Ships',
  handle: 'iris_ships',
  niche: 'shipping small SaaS products',
  tone: 'plain',
  bio: 'One shipped feature a week.',
  bible: 'Iris shows the change before she names it.',
  affiliationLine: "I'm building Formstep, so take this with salt.",
  pillars: ['Shipping'],
  platform: 'x' as const,
  sponsorDial: 0.3,
  repliesPerDay: REPLIES_PER_DAY_DEFAULT,
  timezone: TIMEZONE,
}

async function seededAda(t: ReturnType<typeof setup>) {
  const ada = (await t.query(api.private.accounts.list, {})).find(
    (account) => account.handle === 'ada_automates' && account.platform === 'x'
  )
  if (!ada) throw new Error('seed has no Ada')
  return ada
}
