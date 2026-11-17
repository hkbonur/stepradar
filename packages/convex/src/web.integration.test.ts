import { describe, expect, it } from 'vitest'
import { api, internal } from './_generated/api'
import { N8N_FORUM, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

describe('the web search', () => {
  it('reads a forum topic it found whole and drafts a reply, and hears it once', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum', forum: N8N_FORUM, handle: 'onurhkb' }))
    const first = await t.action(internal.internal.webSearch.search, { accountId: account._id })
    expect(first).toMatchObject({ asked: 2, whole: { kept: 3 } })
    await t.finishAllScheduledFunctions(() => {})
    const replies = await t.run((ctx) => ctx.db.query('replies').collect())
    expect(replies.map((reply) => [reply.origin, reply.status])).toEqual([
      ['web', 'draft'],
      ['web', 'draft'],
      ['web', 'draft'],
    ])
    expect(replies[0]?.thread).toMatchObject({ title: 'Which form tool chases clients for missing documents?', community: 'Questions' })
    // Three a pass: the fourth thread found is kept on the next, and then every one is heard already.
    expect(await t.action(internal.internal.webSearch.search, { accountId: account._id })).toMatchObject({ whole: { kept: 1 } })
    expect(await t.action(internal.internal.webSearch.search, { accountId: account._id })).toMatchObject({ whole: { kept: 0 } })
  })

  it('keeps a Reddit thread from its snippet to wait for the paste, then drafts from the pasted thread', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit', handle: 'mellosty' })
      await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: [], searchTerms: ['n8n intake'] } })
      return account
    })
    const result = await t.action(internal.internal.webSearch.search, { accountId: account._id })
    // Threads that name the sponsor are kept by rule and score highest (ADR 0007), so they fill the pass.
    expect(result).toMatchObject({ asked: 4, snippets: { kept: 3 } })
    const found = await t.run((ctx) => ctx.db.query('replies').collect())
    expect(found.every((reply) => reply.status === 'unread' && reply.origin === 'web' && reply.thread.author === null)).toBe(true)
    const [waiting] = found
    if (waiting === undefined) throw new Error('no thread found')
    expect(waiting.thread.text).toContain('Formstep')

    await t.action(api.private.replies.pasteThread, {
      accountId: account._id,
      url: waiting.thread.url,
      text: 'We onboard ten clients a month and chase their documents by hand. What would you use to collect them, with reminders?',
    })
    await t.finishAllScheduledFunctions(() => {})
    const pasted = await t.run((ctx) => ctx.db.get(waiting._id))
    expect(pasted).toMatchObject({ status: 'draft', origin: 'web', operatorAsked: true })
    expect(pasted?.thread.text).toContain('We onboard ten clients a month')
  })

  it('looks nowhere it cannot, and asks the operator to search now only where it looks', async () => {
    const t = setup()
    const x = await t.run((ctx) => insertAccount(ctx))
    expect(await t.action(internal.internal.webSearch.search, { accountId: x._id })).toEqual({
      skipped: 'the web search does not look on X',
    })
    await expect(t.mutation(api.private.replies.searchWebNow, { accountId: x._id })).rejects.toThrow('The web search does not look on X.')
  })

  it('asks for the search key once on the checklist, and ticks it off when the key is set', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'mellosty' }))
    await t.mutation(internal.internal.webSearch.askForSearchKey, { accountId: account._id })
    await t.mutation(internal.internal.webSearch.askForSearchKey, { accountId: account._id })
    const open = () => t.run((ctx) => ctx.db.query('checklistItems').collect())
    expect((await open()).filter((item) => item.action?.kind === 'set_provider_key')).toMatchObject([
      { title: 'Add the Serper API key for u/mellosty', status: 'open', action: { kind: 'set_provider_key', key: 'SERPER_API_KEY' } },
    ])
    await t.mutation(api.private.keys.set, { name: 'SERPER_API_KEY', value: 'serper-key-0123456789' })
    expect((await open()).filter((item) => item.action?.kind === 'set_provider_key')).toMatchObject([{ status: 'done' }])
  })
})

describe('the community finder', () => {
  it('ranks the places where customers asked, on Reddit and on forums, and says where the account listens', async () => {
    const t = setup()
    const account = await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit', handle: 'mellosty' })
      await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Typeform'], searchTerms: ['n8n intake'] } })
      await ctx.db.insert('communities', {
        accountId: account._id,
        name: 'nocode',
        rulesText: 'Be kind.',
        selfPromotion: 'unknown',
        reason: 'no rule speaks of it',
        rulesReadAt: Date.now(),
      })
      return account
    })
    const found = await t.action(api.private.finder.find, { accountId: account._id })
    expect(found.asked).toBe(6)
    expect(found.places.map((row) => [row.place, row.listening])).toEqual([
      [{ kind: 'subreddit', name: 'nocode' }, true],
      [{ kind: 'forum', host: 'community.example.com' }, false],
    ])
    expect(found.places[0]?.customers).toBeGreaterThan(0)
    expect(found.places[0]?.examples.length).toBeLessThanOrEqual(3)

    // Before any account exists the setup asks for the product alone: the same places, listened in by none.
    const first = await t.action(api.private.finder.find, {})
    expect(first.places.map((row) => [row.place, row.listening])).toEqual([
      [{ kind: 'subreddit', name: 'nocode' }, false],
      [{ kind: 'forum', host: 'community.example.com' }, false],
    ])
  })
})
