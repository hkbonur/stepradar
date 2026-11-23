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
      'community',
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

  it('drafts a reply to a thread the operator pasted where nothing searches, once', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'linkedin', handle: 'ada-lovelace' }))
    const url = 'https://www.linkedin.com/posts/dana-ruiz_retries-activity-7123456789-abcd'
    const paste = (link: string) =>
      t.action(api.private.replies.pasteThread, { accountId: account._id, url: link, text: 'How do you stop retries running twice?' })
    await paste(url)
    await t.finishAllScheduledFunctions(() => {})
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    expect(replies).toMatchObject([
      {
        origin: 'pasted',
        status: 'draft',
        operatorAsked: true,
        inReplyTo: 'urn:li:activity:7123456789',
        // The link names its author; nothing says when it was posted or how far it reaches, so neither is made up.
        thread: { author: { handle: 'dana-ruiz' }, text: 'How do you stop retries running twice?', postedAt: null, reach: null },
      },
    ])
    await expect(paste(url)).rejects.toThrow('This thread already has a reply; it is on this page.')
    await expect(paste('https://x.com/dana/status/1840')).rejects.toThrow('That is no link to a thread on LinkedIn.')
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

  it("answers a pasted Reddit thread under the rules the operator pasted while the app's keys are not set, and asks for them without", async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'nora' }))
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const url = 'https://www.reddit.com/r/n8n/comments/1abcde/form_webhook_runs_twice/'
    const text = 'My form webhook runs twice. How do you dedupe it?'
    await expect(t.action(api.private.replies.pasteThread, { accountId: account._id, url, text })).rejects.toThrow(
      'Stepradar could not read the rules of r/n8n: The Reddit app ID is not set. Add it on the Providers page. Paste them with the thread instead.'
    )
    await expect(t.action(api.private.replies.pasteThread, { accountId: account._id, url, text, rules: '  ' })).rejects.toThrow(
      'Paste the community’s rules, or leave the field empty.'
    )
    const rules = '1. No self-promotion outside the weekly thread.'
    await t.action(api.private.replies.pasteThread, { accountId: account._id, url, text, rules })
    expect(await t.run((ctx) => ctx.db.query('communities').collect())).toMatchObject([{ name: 'n8n', rulesText: rules }])
    expect(await t.run((ctx) => ctx.db.query('replies').collect())).toMatchObject([
      { origin: 'pasted', inReplyTo: 't3_1abcde', thread: { community: 'n8n' } },
    ])
  })

  it('refuses rules pasted with a thread that names no community', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'linkedin', handle: 'ada-lovelace' }))
    await expect(
      t.action(api.private.replies.pasteThread, {
        accountId: account._id,
        url: 'https://www.linkedin.com/posts/dana-ruiz_retries-activity-7123456789-abcd',
        text: 'Retries?',
        rules: 'Be kind.',
      })
    ).rejects.toThrow('This thread names no community, so it takes no rules.')
  })

  it('answers nothing in a community whose rules it cannot read, and says so', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'hackernews', handle: 'nora' }))
    vi.spyOn(mockClassifier, 'communityRules').mockRejectedValue(new Error('the model is down'))
    const outcome = await t.action(internal.internal.replies.listen, { accountId: account._id })
    expect(outcome).toMatchObject({ rulesUnread: [{ name: 'Hacker News', error: 'the model is down' }] })
    expect(await t.run((ctx) => ctx.db.query('replies').collect())).toEqual([])
    await expect(
      t.action(api.private.replies.pasteThread, {
        accountId: account._id,
        url: 'https://news.ycombinator.com/item?id=41000000',
        text: 'Retries?',
      })
    ).rejects.toThrow('Stepradar could not read the rules of Hacker News: the model is down')
  })
})
