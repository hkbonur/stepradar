import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { cannotRead } from './providers/platforms'
import { mockActivity } from './providers/platforms/mock/activity'
import { HEARD_FIT, N8N_FORUM, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

// The mock reader lists the mock activity as the account's own items; the match test says which the operator made.
vi.mock('./providers/platforms/mock/activity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./providers/platforms/mock/activity')>()
  return { ...actual, mockActivity: vi.fn(actual.mockActivity) }
})

afterEach(() => {
  vi.mocked(mockActivity).mockReset()
})

const HOUR = 3_600_000

/** A forum on software Stepradar cannot read: its steps are the operator's. */
const ZAPIER_FORUM = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const }

describe('a forum account', () => {
  it("listens on a Discourse forum in its categories, under each category's rules, and drafts replies to rewrite", async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', forum: N8N_FORUM, handle: 'ada' }))
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    expect(replies.length).toBeGreaterThan(0)
    expect(replies.every((reply) => reply.thread.community !== null)).toBe(true)
    // The mock forum's guidelines forbid advertising, so no reply there names the sponsor.
    const communities = await t.run((ctx) => ctx.db.query('communities').collect())
    expect(communities.length).toBeGreaterThan(0)
    expect(communities.every((community) => community.selfPromotion === 'forbidden')).toBe(true)
    expect(replies.filter((reply) => reply.status === 'draft').every((reply) => !reply.text.includes('Formstep'))).toBe(true)

    // Once it has met categories, half the next sweep keeps to them.
    expect(await t.query(internal.internal.replies.searchedCommunitiesOf, { accountId: account._id })).toEqual(
      communities.map((community) => community.name)
    )
  })

  it('listens on an inSided forum in its new topics, and says nothing is unreadable', async () => {
    const t = setup()
    const forum = { ...ZAPIER_FORUM, software: 'insided' as const }
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', forum, handle: 'ada' }))
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    expect(replies.length).toBeGreaterThan(0)
    expect(replies.every((reply) => reply.names === undefined)).toBe(true)
    const { blockers } = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(blockers.filter((blocker) => blocker.kind === 'unreadable')).toEqual([])
  })

  it('looks again at a forum it could not read, and keeps it as inSided once its sweep finds it so', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    // Long after the saved page's topics, so the sweep finds nothing new to ask the session about.
    // Its timeouts are faked too, so the reader's three seconds between pages pass at once.
    vi.useFakeTimers({ now: Date.parse('2027-02-01T00:00:00Z'), toFake: ['Date', 'setTimeout'], shouldAdvanceTime: true })
    const recent = readFileSync(new URL('./providers/platforms/fixtures/insided-recent.html', import.meta.url), 'utf8')
    const pages: Record<string, string> = {
      'https://community.zapier.com/robots.txt': 'User-agent: *\nDisallow: /members/\nDisallow: sort=\nDisallow: search?q=',
      'https://community.zapier.com/activity/recent': recent,
    }
    const asked: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        asked.push(String(input))
        const page = pages[String(input)]
        return page === undefined ? new Response('not found', { status: 404 }) : new Response(page)
      })
    )
    try {
      const t = setup()
      const forum = { ...ZAPIER_FORUM, name: 'community.zapier.com' }
      const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', forum, handle: 'ada' }))
      const unreadable = async () =>
        (await t.query(api.private.inbox.view, { now: Date.now() })).blockers.filter((blocker) => blocker.kind === 'unreadable')
      expect(await unreadable()).toHaveLength(1)
      await t.mutation(api.private.replies.listenNow, { accountId: account._id })
      await t.finishAllScheduledFunctions(vi.runAllTimers)
      expect((await t.run((ctx) => ctx.db.get(account._id)))?.forum).toEqual({ ...ZAPIER_FORUM, software: 'insided' })
      expect(await unreadable()).toEqual([])
      expect(asked).toContain('https://community.zapier.com/site/basic-info.json')
      expect(asked.filter((url) => url.includes('/members/') || url.includes('sort=') || url.includes('search?q='))).toEqual([])
    } finally {
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
      vi.useRealTimers()
    }
  })

  it('leaves every step on a forum Stepradar cannot read to the operator', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', forum: ZAPIER_FORUM, handle: 'ada' }))
    await expect(t.mutation(api.private.replies.listenNow, { accountId: account._id })).rejects.toThrow(
      cannotRead({ platform: 'forum', forum: ZAPIER_FORUM }, 'search')
    )
  })

  it("finds the operator's reply to a topic posted under a later post of it, and reads the comments under it", async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', forum: N8N_FORUM, handle: 'ada' }))
    const now = Date.now()
    const replyId = await t.run((ctx) =>
      ctx.db.insert('replies', {
        accountId: account._id,
        origin: 'search',
        inReplyTo: '41',
        thread: {
          url: 'https://community.n8n.io/t/form-webhook-runs-twice/41',
          title: 'Form webhook runs twice',
          text: 'My form webhook runs twice when the client double-clicks.',
          postedAt: now - 5 * HOUR,
          author: { handle: 'dana', name: 'Dana Ruiz' },
          reach: 2,
          community: 'Questions',
        },
        fit: HEARD_FIT,
        status: 'draft',
        text: 'Dedupe on the submission id before the workflow runs.',
        operatorAsked: false,
        heardAt: now - 3 * HOUR,
        writtenAt: now - 2 * HOUR,
        mock: true,
      })
    )
    // The operator clicked Reply under the third post of the topic, in their own words.
    vi.mocked(mockActivity).mockReturnValue([
      {
        externalId: '41/7',
        parts: ['I keep a table of submission ids and skip any I have seen.'],
        postedAt: now - HOUR,
        parentId: '41/3',
        url: 'https://community.n8n.io/t/form-webhook-runs-twice/41/7',
        community: 'Questions',
      },
    ])
    expect(await t.action(internal.internal.match.match, { accountId: account._id })).toMatchObject({ replies: 1 })
    expect(await t.run((ctx) => ctx.db.get(replyId))).toMatchObject({
      status: 'posted',
      posted: { kind: 'found', externalId: '41/7', url: 'https://community.n8n.io/t/form-webhook-runs-twice/41/7' },
    })
    await t.action(internal.internal.comments.poll, { accountId: account._id })
    const comments = await t.run((ctx) => ctx.db.query('comments').collect())
    expect(comments.length).toBeGreaterThan(0)
    expect(comments.every((comment) => comment.inReplyTo === '41/7' && comment.url.startsWith('https://community.n8n.io/'))).toBe(true)
    // A forum's post names no category, so a comment is said where the reply it answers was: its answer keeps that category's rules.
    expect(comments.every((comment) => comment.community === 'Questions')).toBe(true)
  })
})
