import { BACKLINK_OPT_OUT_LINE } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

/** A workspace with a profile to propose from (Formstep, the fixtures' sponsor). */
async function workspace(t: ReturnType<typeof setup>): Promise<Id<'workspaces'>> {
  return t.run(async (ctx) => {
    const account = await insertAccount(ctx)
    await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Tally'], searchTerms: ['intake forms'] } })
    return account.workspaceId
  })
}

describe('backlink searches (ADR 0014, decision 2)', () => {
  it('proposes from the product, with its name off its own site, and stores nothing', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    const proposal = await t.action(api.private.backlinks.proposeSearches, {})
    expect(proposal.searches).toEqual(['best intake forms tools', 'Tally alternatives', '"Formstep" -site:formstep.io'])
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkSearches).toBeUndefined()
  })

  it('saves what the operator wrote, each once, and refuses past the limit', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    const kept = await t.mutation(api.private.backlinks.setSearches, {
      searches: ['best intake forms tools', '  Best intake  forms tools', ''],
    })
    expect(kept).toBe(1)
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkSearches).toEqual(['best intake forms tools'])
    const many = Array.from({ length: 31 }, (_, index) => `search ${index}`)
    await expect(t.mutation(api.private.backlinks.setSearches, { searches: many })).rejects.toThrow('Keep to 30 backlink searches.')
  })
})

describe('the affiliate program (ADR 0014, decision 5)', () => {
  const program = { url: 'formstep.io/affiliate', commission: '20% for 3 months, then 40% to month 12', offer: '', linkDomain: '' }

  it('keeps the program as stated, and forgets it on remove', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    await t.mutation(api.private.backlinks.setAffiliateProgram, program)
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.affiliateProgram).toEqual({
      url: 'https://formstep.io/affiliate',
      commission: '20% for 3 months, then 40% to month 12',
    })
    await t.mutation(api.private.backlinks.removeAffiliateProgram, {})
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.affiliateProgram).toBeUndefined()
  })

  it('refuses a link domain that is the sponsor’s own', async () => {
    const t = setup()
    await workspace(t)
    await expect(t.mutation(api.private.backlinks.setAffiliateProgram, { ...program, linkDomain: 'formstep.io' })).rejects.toThrow(
      'Leave this empty: links on formstep.io are your product’s own.'
    )
  })
})

type Test = ReturnType<typeof setup>

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-05T09:00:00Z'), toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

/** Find backlinks, and the pass it starts run to its end (mock mode: the mock's Google results, pages and ranks). */
async function findBacklinks(t: Test) {
  await t.mutation(api.private.backlinks.find, {})
  await t.finishAllScheduledFunctions(() => {})
  return t.query(api.private.backlinks.list, { now: Date.now() })
}

async function searchAsked(t: Test, requestId: Id<'requests'>): Promise<string[]> {
  const request = await t.run(async (ctx) => ctx.db.get(requestId))
  if (request?.ask.kind !== 'search_google') throw new Error('asked no search of Google')
  return request.ask.queries
}

describe('a backlink pass (ADR 0014, decisions 2 to 4)', () => {
  it('asks ten searches, the ones never asked first, then the ones asked longest ago, for no account, passing over by host', async () => {
    const t = setup()
    await workspace(t)
    const searches = Array.from({ length: 12 }, (_, index) => `best tools ${index}`)
    await t.mutation(api.private.backlinks.setSearches, { searches })
    const first = await t.mutation(internal.internal.backlinks.find, {})
    expect(await searchAsked(t, first)).toEqual(searches.slice(0, 10))
    const request = await t.run(async (ctx) => ctx.db.get(first))
    expect(request?.accountId).toBeUndefined()
    if (request?.ask.kind !== 'search_google') throw new Error('asked no search of Google')
    expect(request.ask.passOver).toEqual(
      expect.arrayContaining(['formstep.io', 'reddit.com', 'linkedin.com', 'youtube.com', 'community.n8n.io'])
    )
    await expect(t.mutation(api.private.backlinks.find, {})).rejects.toThrow('A backlink pass is already running.')
    await t.finishAllScheduledFunctions(() => {})

    vi.advanceTimersByTime(60_000)
    const second = await t.mutation(internal.internal.backlinks.find, {})
    expect((await searchAsked(t, second)).slice(0, 2)).toEqual(['best tools 10', 'best tools 11'])
  })

  it('keeps five backlinks a pass, best placed first, with their rank and contact, remembers what it read, and passes over their domains next time', async () => {
    const t = setup()
    await workspace(t)
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools', 'tally alternatives'] })
    const view = await findBacklinks(t)
    expect(view.pass).toMatchObject({ kind: 'read', searched: 2, read: 5, kept: 5, unresolved: 0 })
    expect(view.backlinks).toHaveLength(5)
    expect(view.backlinks.map((backlink) => backlink.google.position)).toEqual([1, 1, 2, 2, 3])
    const [best] = view.backlinks
    expect(best).toMatchObject({ kind: 'tool_list', status: { kind: 'new' }, competitorsNamed: ['Tally'] })
    expect(best?.contacts).toEqual(
      expect.arrayContaining([
        { kind: 'page', url: `https://${best?.host}/contact`, label: 'Contact' },
        { kind: 'email', address: `editor@${best?.host}`, foundOn: `https://${best?.host}/contact` },
      ])
    )

    const next = await t.mutation(internal.internal.backlinks.find, {})
    const request = await t.run(async (ctx) => ctx.db.get(next))
    if (request?.ask.kind !== 'search_google') throw new Error('asked no search of Google')
    expect(request.ask.passOver).toEqual(expect.arrayContaining(view.backlinks.map((backlink) => backlink.domain)))
    expect(request.ask.known).toHaveLength(5)
  })

  it('hears the pass from the extension’s answer, and follows a forum’s result to its address before the host rules', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    const requestId = await t.run(async (ctx) => {
      const id = await ctx.db.insert('requests', {
        ask: { kind: 'search_google', queries: ['best intake forms tools'], passOver: ['reddit.com'], known: [] },
        status: { kind: 'claimed', at: Date.now() },
        createdAt: Date.now(),
      })
      await ctx.db.patch(workspaceId, { backlinkPass: { kind: 'running', startedAt: Date.now(), requestId: id } })
      return id
    })
    const result = (position: number, url: string) => ({
      position,
      title: `Result ${position}`,
      host: new URL(url).hostname,
      breadcrumb: '',
      snippet: '',
      dateShown: null,
      link: { kind: 'resolved', url },
    })
    await t.mutation(internal.internal.extension.answer, {
      requestId,
      answer: {
        searches: [
          {
            query: 'best intake forms tools',
            results: [
              result(1, 'https://www.reddit.com/r/Accounting/comments/1/x'),
              result(2, 'https://lists.example/best-intake-tools'),
              { ...result(3, 'https://a.example/'), link: { kind: 'unresolved', why: 'Google’s link redirected to no address.' } },
            ],
          },
        ],
      },
    })
    await t.finishAllScheduledFunctions(() => {})
    const view = await t.query(api.private.backlinks.list, { now: Date.now() })
    expect(view.pass).toMatchObject({ kind: 'read', searched: 1, read: 1, kept: 1, unresolved: 1 })
    expect(view.backlinks.map((backlink) => backlink.host)).toEqual(['lists.example'])
  })

  it('fails the pass with the extension’s words when its search of Google fails', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    await t.run(async (ctx) => {
      const requestId = await ctx.db.insert('requests', {
        ask: { kind: 'search_google', queries: ['best intake forms tools'], passOver: [], known: [] },
        status: { kind: 'claimed', at: Date.now() },
        createdAt: Date.now(),
      })
      await ctx.db.patch(workspaceId, { backlinkPass: { kind: 'running', startedAt: Date.now(), requestId } })
      return requestId
    })
    const [request] = await t.run(async (ctx) => ctx.db.query('requests').collect())
    await t.mutation(internal.internal.extension.fail, {
      requestId: request?._id ?? '',
      error: 'Allow Stepradar in Incognito in chrome://extensions',
    })
    const view = await t.query(api.private.backlinks.list, { now: Date.now() })
    expect(view.pass).toMatchObject({ kind: 'failed', error: 'Allow Stepradar in Incognito in chrome://extensions', refused: true })
    expect(view.busy).toBe(false)
  })

  it('refuses while no backlink search is saved', async () => {
    const t = setup()
    await workspace(t)
    await expect(t.mutation(internal.internal.backlinks.find, {})).rejects.toThrow('Save some backlink searches first')
  })
})

describe('what becomes of a backlink (ADR 0014, decisions 6 and 8)', () => {
  async function oneBacklink(t: Test): Promise<Id<'backlinks'>> {
    await workspace(t)
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
    const [backlink] = (await findBacklinks(t)).backlinks
    if (backlink === undefined) throw new Error('kept no backlink')
    return backlink._id
  }

  it('drafts a message in the account picked, with the opt-out line, then the operator writes and the site says no', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    const [account] = await t.run(async (ctx) => ctx.db.query('accounts').collect())
    if (account === undefined) throw new Error('no account')
    const message = await t.action(api.private.backlinks.draftMessage, { backlinkId, accountId: account._id })
    expect(message).toContain(account.affiliationLine)
    expect(message.endsWith(BACKLINK_OPT_OUT_LINE)).toBe(true)

    await expect(t.mutation(api.private.backlinks.saidNo, { backlinkId })).rejects.toThrow('Only a site you wrote to can say no.')
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'email' })
    await expect(t.action(api.private.backlinks.draftMessage, { backlinkId, accountId: account._id })).rejects.toThrow(
      'A message is drafted only for a new backlink.'
    )
    await t.mutation(api.private.backlinks.saidNo, { backlinkId })
    const row = (await t.query(api.private.backlinks.list, { now: Date.now() })).backlinks.find((backlink) => backlink._id === backlinkId)
    expect(row?.status.kind).toBe('said_no')
  })

  it('keeps when a let-go backlink was contacted, and drafts at most five messages in seven days', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'form' })
    await t.mutation(api.private.backlinks.letGo, { backlinkId })
    const row = (await t.query(api.private.backlinks.list, { now: Date.now() })).backlinks.find((backlink) => backlink._id === backlinkId)
    expect(row?.status).toMatchObject({ kind: 'let_go', contacted: { way: 'form' } })

    const [account] = await t.run(async (ctx) => ctx.db.query('accounts').collect())
    if (account === undefined) throw new Error('no account')
    await t.run(async (ctx) => {
      const backlink = await ctx.db.get(backlinkId)
      if (backlink === null) throw new Error('no backlink')
      const { _id, _creationTime, ...fields } = backlink
      for (const index of [1, 2, 3, 4, 5])
        await ctx.db.insert('backlinks', {
          ...fields,
          url: `https://other-${index}.example/list`,
          status: { kind: 'new' },
          message: { text: `Message ${index}`, accountId: account._id, draftedAt: Date.now() - index * 60_000 },
        })
    })
    expect((await t.query(api.private.backlinks.list, { now: Date.now() })).nextMessageAt).not.toBeNull()
    const fresh = await t.run(async (ctx) => {
      const backlink = await ctx.db.get(backlinkId)
      if (backlink === null) throw new Error('no backlink')
      const { _id, _creationTime, message: _message, ...fields } = backlink
      return ctx.db.insert('backlinks', { ...fields, url: 'https://fresh.example/list', status: { kind: 'new' } })
    })
    await expect(t.action(api.private.backlinks.draftMessage, { backlinkId: fresh, accountId: account._id })).rejects.toThrow(
      'Five messages were drafted in the last seven days'
    )
  })
})
