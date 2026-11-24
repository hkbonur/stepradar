import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { cannotRead, capabilitiesOf, realReader } from './providers/platforms'
import { communitiesToRead, storeCommunityRules } from './core/communities'
import { mockClassifier } from './providers/classifier/mock'
import { N8N_FORUM, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

/** A forum on software Stepradar cannot read. */
const ZAPIER_FORUM = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('platform readers', () => {
  it('leaves a step its reader cannot do to the operator, and names the step', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { forum: ZAPIER_FORUM, handle: 'ada' }))

    // A forum on other software reads nothing, so the schedule queues no listening and no comment poll for it.
    await t.mutation(internal.internal.schedule.listen, {})
    await t.mutation(internal.internal.schedule.pollComments, {})
    expect(await t.run((ctx) => ctx.db.query('jobs').collect())).toEqual([])
    await expect(t.mutation(api.private.replies.listenNow, { accountId: account._id })).rejects.toThrow(
      cannotRead({ platform: 'forum', forum: ZAPIER_FORUM }, 'search')
    )
  })

  it('reads Discourse forums in real mode, and Reddit only through the extension', () => {
    // The extension reads a subreddit's posts and its rules through requests (core/requests.ts); the backend reads none of Reddit.
    expect(capabilitiesOf(realReader({ platform: 'reddit' }))).toEqual([])
    // A Discourse forum is read as any visitor reads it; a forum on other software reads nothing.
    expect(capabilitiesOf(realReader({ platform: 'forum', forum: N8N_FORUM }))).toEqual(['search', 'activity', 'comments', 'rules'])
    expect(capabilitiesOf(realReader({ platform: 'forum', forum: ZAPIER_FORUM }))).toEqual([])
  })

  it('reads the rules of each community it meets once a week', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { handle: 'nora' }))
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    const communities = await t.run((ctx) => ctx.db.query('communities').collect())
    expect(communities.length).toBeGreaterThan(0)
    const readAt = communities.map((community) => community.rulesReadAt)
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    expect((await t.run((ctx) => ctx.db.query('communities').collect())).map((community) => community.rulesReadAt)).toEqual(readAt)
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
    const account = await t.run((ctx) => insertAccount(ctx, { handle: 'nora' }))
    vi.spyOn(mockClassifier, 'communityRules').mockRejectedValue(new Error('the model is down'))
    const outcome = await t.action(internal.internal.replies.listen, { accountId: account._id })
    if (!('rulesUnread' in outcome)) throw new Error('the account did not listen')
    expect(outcome.rulesUnread.length).toBeGreaterThan(0)
    expect(outcome.rulesUnread.every((community) => community.error === 'the model is down')).toBe(true)
    expect(await t.run((ctx) => ctx.db.query('replies').collect())).toEqual([])
  })
})
