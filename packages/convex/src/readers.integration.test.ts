import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { ARCHIVE_NEEDS_X } from './core/history'
import { cannotRead, capabilitiesOf, realReader } from './providers/platforms'
import { communitiesToRead, storeCommunityRules } from './core/communities'
import { mockClassifier } from './providers/classifier/mock'
import { N8N_FORUM, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

// Real mode reads Claude for the classifier; these tests read the mock's rules instead.
vi.mock('./providers/classifier/anthropic', async () => {
  const { mockClassifier } = await import('./providers/classifier/mock')
  return { anthropicClassifier: () => mockClassifier, CLASSIFIER_MODEL: 'mock' }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('platform readers', () => {
  it('leaves a step its reader cannot do to the operator, and names the step', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'linkedin', handle: 'ada-lovelace' }))

    // LinkedIn's reader reads nothing, so the schedule queues no listening and no comment poll for it.
    await t.mutation(internal.internal.schedule.listen, {})
    await t.mutation(internal.internal.schedule.pollComments, {})
    expect(await t.run((ctx) => ctx.db.query('jobs').collect())).toEqual([])
    await expect(t.mutation(api.private.replies.listenNow, { accountId: account._id })).rejects.toThrow(
      cannotRead({ platform: 'linkedin' }, 'search')
    )
    await expect(t.mutation(api.private.history.importHistory, { accountId: account._id })).rejects.toThrow(
      cannotRead({ platform: 'linkedin' }, 'activity')
    )
    // The archive and the paste are X's formats.
    await expect(t.mutation(api.private.history.importItems, { accountId: account._id, source: 'paste', posts: [] })).rejects.toThrow(
      ARCHIVE_NEEDS_X
    )
  })

  it("reads on Reddit, Hacker News and Discourse forums in real mode, Reddit's account only once connected, and nothing on X or LinkedIn", () => {
    expect(capabilitiesOf(realReader({ platform: 'hackernews' }, null, {}))).toEqual(['search', 'activity', 'comments', 'rules'])
    expect(capabilitiesOf(realReader({ platform: 'reddit' }, null, {}))).toEqual(['search', 'rules'])
    expect(capabilitiesOf(realReader({ platform: 'reddit' }, { refreshToken: 'grant' }, {}))).toEqual([
      'search',
      'mentions',
      'activity',
      'comments',
      'rules',
    ])
    expect(capabilitiesOf(realReader({ platform: 'x' }, null, {}))).toEqual([])
    expect(capabilitiesOf(realReader({ platform: 'linkedin' }, null, {}))).toEqual([])
    // A Discourse forum is read as any visitor reads it, mentions aside; a forum on other software reads nothing.
    expect(capabilitiesOf(realReader({ platform: 'forum', forum: N8N_FORUM }, null, {}))).toEqual([
      'search',
      'activity',
      'comments',
      'rules',
    ])
    const zapier = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const }
    expect(capabilitiesOf(realReader({ platform: 'forum', forum: zapier }, null, {}))).toEqual([])
  })

  it('listens on Hacker News through its search, and keeps where each thread was said', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'hackernews', handle: 'nora' }))
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    expect(replies.length).toBeGreaterThan(0)
    for (const reply of replies) expect(reply).toMatchObject({ origin: 'search', thread: { community: 'Hacker News' } })
    // Hacker News gets talking points for the operator to write from, not a comment.
    expect(replies.filter((reply) => reply.status === 'draft').every((reply) => reply.text.startsWith('- '))).toBe(true)

    // It met Hacker News, read its guidelines and found they discourage promotion; within the week they are not read again.
    const communities = await t.run((ctx) => ctx.db.query('communities').collect())
    expect(communities).toMatchObject([{ name: 'Hacker News', selfPromotion: 'forbidden' }])
    const readAt = communities[0]?.rulesReadAt
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    expect((await t.run((ctx) => ctx.db.query('communities').collect())).map((community) => community.rulesReadAt)).toEqual([readAt])
  })

  it('reads a community once whatever the case of its name', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'ada_automates' }))
    const read = { rulesText: 'No self-promotion.', selfPromotion: 'forbidden' as const, reason: 'a rule forbids promotion' }
    await t.run(async (ctx) => {
      await storeCommunityRules(ctx, account._id, { name: 'n8n', ...read }, Date.now())
      await storeCommunityRules(ctx, account._id, { name: 'N8N', ...read }, Date.now())
      expect(await communitiesToRead(ctx, account._id, ['N8N', 'zapier'], Date.now())).toEqual(['zapier'])
    })
    expect((await t.run((ctx) => ctx.db.query('communities').collect())).map((community) => community.name)).toEqual(['n8n'])
  })

  it("keeps half a Reddit sweep to the account's own communities, and reads everywhere for the rest", async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'ada_automates' }))
    const read = { rulesText: 'Be kind.', selfPromotion: 'allowed' as const, reason: 'no rule against it' }
    await t.run((ctx) => storeCommunityRules(ctx, account._id, { name: 'n8n', ...read }, Date.now()))
    expect(await t.query(internal.internal.replies.searchedCommunitiesOf, { accountId: account._id })).toEqual(['n8n'])
    await t.action(internal.internal.replies.listen, { accountId: account._id })
    const heard = await t.run((ctx) => ctx.db.query('replies').collect())
    const kept = heard.filter((reply) => reply.inReplyTo.startsWith('mock-reddit-kept-'))
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.every((reply) => reply.thread.community === 'n8n')).toBe(true)
    expect(heard.some((reply) => !reply.inReplyTo.startsWith('mock-reddit-kept-'))).toBe(true)
  })

  it('answers nothing in a community whose rules it cannot read, and says so', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'hackernews', handle: 'nora' }))
    vi.spyOn(mockClassifier, 'communityRules').mockRejectedValue(new Error('the model is down'))
    const outcome = await t.action(internal.internal.replies.listen, { accountId: account._id })
    expect(outcome).toMatchObject({ rulesUnread: [{ name: 'Hacker News', error: 'the model is down' }] })
    expect(await t.run((ctx) => ctx.db.query('replies').collect())).toEqual([])
  })
})
