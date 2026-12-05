import { BACKLINK_MESSAGES_PER_WEEK, DAY_MS } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { NO_SESSION_REFUSAL } from './core/model'
import { mockGoogleAnswer } from './providers/backlinks/mock'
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

/** A workspace with one backlink kept by a pass, new. */
async function oneBacklink(t: Test): Promise<Id<'backlinks'>> {
  await workspace(t)
  await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
  const [backlink] = (await findBacklinks(t)).backlinks
  if (backlink === undefined) throw new Error('kept no backlink')
  return backlink._id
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
    expect(request.ask.passOver).toEqual(expect.arrayContaining(['formstep.io', 'linkedin.com', 'youtube.com', 'community.n8n.io']))
    // A Reddit result is followed, as a ranked thread (ADR 0018).
    expect(request.ask.passOver).not.toContain('reddit.com')
    await expect(t.mutation(api.private.backlinks.find, {})).rejects.toThrow('A backlink pass is already running.')
    await t.finishAllScheduledFunctions(() => {})

    vi.advanceTimersByTime(60_000)
    const second = await t.mutation(internal.internal.backlinks.find, {})
    expect((await searchAsked(t, second)).slice(0, 2)).toEqual(['best tools 10', 'best tools 11'])
  })

  it('keeps the backlinks a pass reads, best placed first, best placed first, with their rank and contact, remembers what it read, and passes over their domains next time', async () => {
    const t = setup()
    await workspace(t)
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools', 'tally alternatives'] })
    const view = await findBacklinks(t)
    expect(view.pass).toMatchObject({ kind: 'read', searched: 2, read: 6, kept: 6, unresolved: 0 })
    expect(view.backlinks).toHaveLength(6)
    expect(view.backlinks.map((backlink) => backlink.google.position)).toEqual([1, 2, 3, 1, 2, 3])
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
    expect(request.ask.known).toHaveLength(6)
  })

  it('passes over the whole domain of a page a rival or a suite’s vendor owns, never one only read as a poor fit, nor a domain many people’s sites share (ADR 0019)', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
    await t.run(async (ctx) => {
      const readAt = Date.now()
      const result = { workspaceId, title: 'Client onboarding: 6 top tools', why: 'Karbon sells a suite that does this job.', readAt }
      await ctx.db.insert('backlinkResults', {
        ...result,
        url: 'https://karbonhq.com/resources/onboarding',
        host: 'karbonhq.com',
        outcome: 'rival',
      })
      await ctx.db.insert('backlinkResults', {
        ...result,
        url: 'https://weareocta.com/ai-tools',
        host: 'weareocta.com',
        outcome: 'not_kept',
      })
    })
    const requestId = await t.mutation(internal.internal.backlinks.find, {})
    const request = await t.run(async (ctx) => ctx.db.get(requestId))
    if (request?.ask.kind !== 'search_google') throw new Error('asked no search of Google')
    expect(request.ask.passOver).toContain('karbonhq.com')
    expect(request.ask.passOver).not.toContain('weareocta.com')
    expect(request.ask.passOver).not.toContain('medium.com')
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
  it('drafts a message as the operator, with a subject and a way to say no, then the operator writes and the site says no', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    const message = await t.action(api.private.backlinks.draftMessage, { backlinkId, purpose: 'first' })
    expect(message).toContain("I'm building")
    expect(message).toContain("won't follow up")
    const kept = await t.run(async (ctx) => ctx.db.get(backlinkId))
    expect(kept?.message).toMatchObject({ text: message, subject: expect.stringContaining('A suggestion for') })
    expect(kept?.message?.accountId).toBeUndefined()

    await expect(t.mutation(api.private.backlinks.saidNo, { backlinkId })).rejects.toThrow('Only a site you wrote to can say no.')
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'email' })
    await expect(t.action(api.private.backlinks.draftMessage, { backlinkId, purpose: 'first' })).rejects.toThrow(
      'A first message is drafted only for a new backlink.'
    )
    await t.mutation(api.private.backlinks.saidNo, { backlinkId })
    const row = (await t.query(api.private.backlinks.list, { now: Date.now() })).backlinks.find((backlink) => backlink._id === backlinkId)
    expect(row?.status.kind).toBe('said_no')
  })

  it('keeps when a let-go backlink was contacted, and drafts at most the week’s budget of messages in seven days', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'form' })
    await t.mutation(api.private.backlinks.letGo, { backlinkId })
    const row = (await t.query(api.private.backlinks.list, { now: Date.now() })).backlinks.find((backlink) => backlink._id === backlinkId)
    expect(row?.status).toMatchObject({ kind: 'let_go', contacted: { way: 'form' } })

    await t.run(async (ctx) => {
      const backlink = await ctx.db.get(backlinkId)
      if (backlink === null) throw new Error('no backlink')
      const { _id, _creationTime, ...fields } = backlink
      for (let index = 1; index <= BACKLINK_MESSAGES_PER_WEEK; index++)
        await ctx.db.insert('backlinks', {
          ...fields,
          url: `https://other-${index}.example/list`,
          status: { kind: 'new' },
          message: { text: `Message ${index}`, draftedAt: Date.now() - index * 60_000 },
        })
    })
    expect((await t.query(api.private.backlinks.list, { now: Date.now() })).nextMessageAt).not.toBeNull()
    const fresh = await t.run(async (ctx) => {
      const backlink = await ctx.db.get(backlinkId)
      if (backlink === null) throw new Error('no backlink')
      const { _id, _creationTime, message: _message, ...fields } = backlink
      return ctx.db.insert('backlinks', { ...fields, url: 'https://fresh.example/list', status: { kind: 'new' } })
    })
    await expect(t.action(api.private.backlinks.draftMessage, { backlinkId: fresh, purpose: 'first' })).rejects.toThrow(
      `${BACKLINK_MESSAGES_PER_WEEK} messages were drafted in the last seven days`
    )
  })
})

describe('the weekly pass (ADR 0014, decision 2)', () => {
  async function googleAsks(t: Test): Promise<number> {
    const requests = await t.run(async (ctx) => ctx.db.query('requests').collect())
    return requests.filter((request) => request.ask.kind === 'search_google').length
  }

  it('starts none without searches, then the first, none again within the week, and the next a week after', async () => {
    const t = setup()
    await workspace(t)
    await t.mutation(internal.internal.backlinks.weekly, {})
    expect(await googleAsks(t)).toBe(0)

    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
    await t.mutation(internal.internal.backlinks.weekly, {})
    await t.finishAllScheduledFunctions(() => {})
    expect((await t.query(api.private.backlinks.list, { now: Date.now() })).pass.kind).toBe('read')
    await t.mutation(internal.internal.backlinks.weekly, {})
    expect(await googleAsks(t)).toBe(1)

    vi.setSystemTime(Date.now() + 7 * DAY_MS)
    await t.mutation(internal.internal.backlinks.weekly, {})
    expect(await googleAsks(t)).toBe(2)
  })
})

describe('the live check (ADR 0014, decision 6)', () => {
  async function status(t: Test, backlinkId: Id<'backlinks'>) {
    return (await t.run(async (ctx) => ctx.db.get(backlinkId)))?.status
  }

  it('reads a contacted page a week after contact, then weekly, and lets it go eight weeks after with nothing found', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'email' })
    expect(await t.action(internal.internal.backlinkLive.checkAll, {})).toEqual({ read: 0, live: 0 })

    vi.setSystemTime(Date.now() + 7 * DAY_MS)
    expect(await t.action(internal.internal.backlinkLive.checkAll, {})).toEqual({ read: 1, live: 0 })
    expect(await status(t, backlinkId)).toMatchObject({ kind: 'contacted', checkedAt: expect.any(Number) })
    expect(await t.action(internal.internal.backlinkLive.checkAll, {})).toEqual({ read: 0, live: 0 })

    vi.setSystemTime(Date.now() + 7 * 7 * DAY_MS)
    await t.action(internal.internal.backlinkLive.checkAll, {})
    expect(await status(t, backlinkId)).toMatchObject({ kind: 'let_go', by: 'check', contacted: { way: 'email' } })
  })

  it('makes a contacted backlink live with what was found, and leaves one the operator moved on as it is', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'form' })
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: { kind: 'linked', rel: 'sponsored' } })
    expect(await status(t, backlinkId)).toMatchObject({ kind: 'live', found: { kind: 'linked', rel: 'sponsored' } })
    await expect(t.mutation(api.private.backlinks.letGo, { backlinkId })).rejects.toThrow('Only a new, contacted or lost backlink')
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: null })
    await t.mutation(api.private.backlinks.letGo, { backlinkId })
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: { kind: 'linked', rel: 'followed' } })
    expect(await status(t, backlinkId)).toMatchObject({ kind: 'let_go', contacted: { way: 'form' } })
  })
})

describe('after the first message (ADR 0014, the operator’s answers of 2026-12-05)', () => {
  async function contactedBacklink(t: Test) {
    const backlinkId = await oneBacklink(t)
    await t.action(api.private.backlinks.draftMessage, { backlinkId, purpose: 'first' })
    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'email' })
    return backlinkId
  }
  async function row(t: Test, backlinkId: Id<'backlinks'>) {
    return t.run(async (ctx) => ctx.db.get(backlinkId))
  }

  it('names a stored program in a first message with its link and no terms, and gives its terms to a site that asks for money (ADR 0016)', async () => {
    const t = setup()
    await workspace(t)
    await t.mutation(api.private.backlinks.setAffiliateProgram, {
      url: 'formstep.affonso.io',
      commission: '20% for 3 months',
      offer: '',
      linkDomain: '',
    })
    const backlinkId = await contactedBacklink(t)
    const first = (await row(t, backlinkId))?.message?.text ?? ''
    expect(first).toContain('https://formstep.affonso.io')
    expect(first).not.toContain('20%')
    await t.action(api.private.backlinks.siteAnswered, { backlinkId, text: 'We charge a fee to list tools.' })
    const answer = await t.action(api.private.backlinks.draftMessage, { backlinkId, purpose: 'answer' })
    expect(answer).toContain('affiliate program pays 20% for 3 months')
  })

  it('refuses a first message when the page can no longer be read, since the message speaks of it (ADR 0016)', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    await t.run((ctx) => ctx.db.patch(backlinkId, { url: 'https://gone.example/gone/list' }))
    await expect(t.action(api.private.backlinks.draftMessage, { backlinkId, purpose: 'first' })).rejects.toThrow(
      'The page can no longer be read (it answered 404)'
    )
    expect((await row(t, backlinkId))?.message).toBeUndefined()
  })

  it('drafts one follow-up a week after contact, cold and counted, then never a second', async () => {
    const t = setup()
    const backlinkId = await contactedBacklink(t)
    const followUp = { backlinkId, purpose: 'follow_up' } as const
    await expect(t.action(api.private.backlinks.draftMessage, followUp)).rejects.toThrow('a week after you wrote')

    const waits = async () => (await t.query(api.private.inbox.view, { now: Date.now() })).items.find((item) => item.id === backlinkId)
    expect(await waits()).toBeUndefined()
    vi.setSystemTime(Date.now() + 7 * DAY_MS)
    expect((await waits())?.summary).toBe('No answer a week after you wrote: draft the one follow-up.')
    const text = await t.action(api.private.backlinks.draftMessage, followUp)
    expect(text).toContain("won't follow up")
    expect((await row(t, backlinkId))?.followUp?.subject).toBeUndefined()
    expect((await row(t, backlinkId))?.followUp?.text).toBe(text)
    await t.mutation(api.private.backlinks.followedUp, { backlinkId })
    expect(await waits()).toBeUndefined()
    await expect(t.mutation(api.private.backlinks.followedUp, { backlinkId })).rejects.toThrow('The follow-up went out already.')
    await expect(t.action(api.private.backlinks.draftMessage, followUp)).rejects.toThrow('there is never a second')
  })

  it('reads what a site wrote back, drafts an answer outside the budget, and drafts nothing to a no', async () => {
    const t = setup()
    const backlinkId = await contactedBacklink(t)
    const answer = { backlinkId, purpose: 'answer' } as const
    await expect(t.action(api.private.backlinks.draftMessage, answer)).rejects.toThrow('An answer is drafted only')

    const read = await t.action(api.private.backlinks.siteAnswered, { backlinkId, text: '  Could you send a short blurb?  ' })
    expect(read.kind).toBe('question')
    expect((await row(t, backlinkId))?.siteAnswer).toMatchObject({ text: 'Could you send a short blurb?', kind: 'question', answer: null })
    const text = await t.action(api.private.backlinks.draftMessage, answer)
    expect(text).not.toContain("won't follow up")
    expect((await row(t, backlinkId))?.siteAnswer?.answer?.text).toBe(text)
    // Drafted, it waits until the operator says they sent it.
    const waits = async () => (await t.query(api.private.inbox.view, { now: Date.now() })).items.some((item) => item.id === backlinkId)
    expect(await waits()).toBe(true)
    await t.mutation(api.private.backlinks.answered, { backlinkId })
    expect(await waits()).toBe(false)
    // A site that wrote back gets no follow-up.
    vi.setSystemTime(Date.now() + 7 * DAY_MS)
    await expect(t.action(api.private.backlinks.draftMessage, { ...answer, purpose: 'follow_up' })).rejects.toThrow('They wrote back')

    await t.action(api.private.backlinks.siteAnswered, { backlinkId, text: 'Not interested, thanks.' })
    await expect(t.action(api.private.backlinks.draftMessage, answer)).rejects.toThrow('They said no')
    const { outreach } = await t.query(api.private.backlinks.list, { now: Date.now() })
    expect(outreach).toMatchObject({ kept: 3, contacted: 1, answered: 1, live: 0, lost: 0, daysToLive: null })
    expect(outreach.answers).toContainEqual({ kind: 'declined', count: 1 })
  })

  it('finds a live backlink lost on its monthly read, drafts asking back once, and reads it again as contacted', async () => {
    const t = setup()
    const backlinkId = await contactedBacklink(t)
    vi.setSystemTime(Date.now() + 14 * DAY_MS)
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: { kind: 'linked', rel: 'followed' } })
    expect((await t.query(api.private.backlinks.list, { now: Date.now() })).outreach).toMatchObject({ live: 1, daysToLive: 14 })
    // Less than went live: the name stays, the link is gone.
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: { kind: 'mention' } })
    expect((await row(t, backlinkId))?.status).toMatchObject({
      kind: 'lost',
      found: { kind: 'linked', rel: 'followed' },
      left: { kind: 'mention' },
    })
    const askBack = { backlinkId, purpose: 'ask_back' } as const
    const text = await t.action(api.private.backlinks.draftMessage, askBack)
    expect(text).toContain("won't follow up")
    expect((await row(t, backlinkId))?.askBack?.subject).toContain('on "')
    await t.mutation(api.private.backlinks.askedBack, { backlinkId, way: 'email' })
    expect((await row(t, backlinkId))?.status).toMatchObject({ kind: 'contacted', contacted: { way: 'email' }, checkedAt: null })
    await expect(t.action(api.private.backlinks.draftMessage, askBack)).rejects.toThrow('Asking back is only for')
    // The name the page kept is no answer to asking back; the link is.
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: { kind: 'mention' } })
    expect((await row(t, backlinkId))?.status.kind).toBe('contacted')
    await t.mutation(internal.internal.backlinkLive.store, { backlinkId, found: { kind: 'linked', rel: 'followed' } })
    expect((await row(t, backlinkId))?.status.kind).toBe('live')
  })
})

describe('backlinks in the inbox (ADR 0014, decision 7)', () => {
  it('lists the new ones after everything else, opens one whole, and shows a failed pass as a blocker until a pass reads', async () => {
    const t = setup()
    const backlinkId = await oneBacklink(t)
    const inbox = await t.query(api.private.inbox.view, { now: Date.now() })
    const backlinks = inbox.items.filter((item) => item.kind === 'backlink')
    expect(backlinks.length).toBeGreaterThan(0)
    expect(inbox.items.at(-1)?.kind).toBe('backlink')
    const open = await t.query(api.private.inbox.item, { item: { kind: 'backlink', id: backlinkId }, now: Date.now() })
    expect(open).toMatchObject({ kind: 'backlink', backlink: { _id: backlinkId }, nextMessageAt: null })

    await t.run(async (ctx) => {
      const workspace = await ctx.db.query('workspaces').first()
      if (workspace === null) throw new Error('no workspace')
      await ctx.db.patch(workspace._id, {
        backlinkPass: { kind: 'failed', at: Date.now(), error: 'Allow Stepradar in Incognito', refused: true, requestId: null },
      })
    })
    const blocked = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(blocked.blockers).toContainEqual({ kind: 'backlinks', title: 'Finding backlinks failed', text: 'Allow Stepradar in Incognito' })

    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'email' })
    expect(await t.query(api.private.inbox.item, { item: { kind: 'backlink', id: backlinkId }, now: Date.now() })).toBeNull()
  })
})

describe('the weekly pass while no session listens (ADR 0014, amended)', () => {
  async function googleAsks(t: Test): Promise<Id<'requests'>[]> {
    const requests = await t.run(async (ctx) => ctx.db.query('requests').collect())
    return requests.filter((request) => request.ask.kind === 'search_google').map((request) => request._id)
  }

  it('asks Google nothing, says so through the session blocker alone, and says it once', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    try {
      const t = setup()
      const workspaceId = await workspace(t)
      await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
      await t.mutation(internal.internal.backlinks.weekly, {})
      expect(await googleAsks(t)).toEqual([])
      const failed = (await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkPass
      expect(failed).toMatchObject({ kind: 'failed', refused: false, requestId: null })
      const kinds = (await t.query(api.private.inbox.view, { now: Date.now() })).blockers.map((blocker) => blocker.kind)
      expect(kinds).toContain('session')
      expect(kinds).not.toContain('backlinks')

      await t.mutation(internal.internal.backlinks.weekly, {})
      expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkPass).toEqual(failed)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('reads again the answer a pass failed reading once a session listens, never searching Google twice for it', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    try {
      const t = setup()
      const workspaceId = await workspace(t)
      await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
      const queries = ['best intake forms tools']
      const requestId = await t.run(async (ctx) => {
        const id = await ctx.db.insert('requests', {
          ask: { kind: 'search_google', queries, passOver: [], known: [] },
          status: { kind: 'answered', at: Date.now(), answer: mockGoogleAnswer(queries) },
          createdAt: Date.now(),
        })
        await ctx.db.patch(workspaceId, {
          backlinkPass: { kind: 'failed', at: Date.now(), error: NO_SESSION_REFUSAL, refused: false, requestId: id },
        })
        return id
      })
      // Still no session: the failure keeps Google's answer.
      await t.mutation(internal.internal.backlinks.weekly, {})
      expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkPass).toMatchObject({ kind: 'failed', requestId })

      await t.mutation(api.private.model.claim, {})
      await t.mutation(internal.internal.backlinks.weekly, {})
      expect(await googleAsks(t)).toEqual([requestId])
      expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkPass).toMatchObject({ kind: 'running', requestId })
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
