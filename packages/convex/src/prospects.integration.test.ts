import { PROSPECT_MESSAGES_PER_WEEK } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type Test = ReturnType<typeof setup>

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-05T09:00:00Z'), toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

const segment = {
  who: 'Norwegian university colleges',
  need: 'Admissions collect documents and consent from applicants by hand.',
  language: 'no',
  country: 'no',
  searches: ['høgskole opptak dokumentasjon', '  høgskole  opptak dokumentasjon', ''],
}

async function workspace(t: Test): Promise<Id<'workspaces'>> {
  return t.run(async (ctx) => (await insertAccount(ctx)).workspaceId)
}

async function oneSegment(t: Test): Promise<Id<'segments'>> {
  await workspace(t)
  return t.mutation(api.private.prospects.saveSegment, segment)
}

/** Find prospects for a segment, and the pass it starts run to its end (mock mode). */
async function findProspects(t: Test, segmentId: Id<'segments'>) {
  await t.mutation(api.private.prospects.find, { segmentId })
  await t.finishAllScheduledFunctions(() => {})
  return t.query(api.private.prospects.list, { now: Date.now() })
}

describe('segments (ADR 0020, decision 2)', () => {
  it('saves a segment tidied, refuses one without searches or with an unknown language, and proposes without storing', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    const saved = await t.run(async (ctx) => ctx.db.get(segmentId))
    expect(saved?.searches).toEqual(['høgskole opptak dokumentasjon'])
    await expect(t.mutation(api.private.prospects.saveSegment, { ...segment, searches: [] })).rejects.toThrow(
      'Write at least one prospect search.'
    )
    await expect(t.mutation(api.private.prospects.saveSegment, { ...segment, language: 'xx' })).rejects.toThrow(
      'Pick the language its searches and messages are written in.'
    )
    const proposal = await t.action(api.private.prospects.proposeSegments, {})
    expect(proposal.segments).toHaveLength(1)
    expect((await t.query(api.private.prospects.list, { now: Date.now() })).segments).toHaveLength(1)
  })
})

describe('a prospect pass (ADR 0020, decisions 3 to 5)', () => {
  it('asks Google in the segment’s language for prospects, keeps organizations with a published address, and passes over their domains next time', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    const view = await findProspects(t, segmentId)
    const request = await t.run(async (ctx) => ctx.db.query('requests').first())
    expect(request?.ask).toMatchObject({ kind: 'search_google', for: 'prospects', locale: { hl: 'no', gl: 'no' } })
    expect(view.prospects.length).toBeGreaterThan(0)
    const [prospect] = view.prospects
    expect(prospect?.status.kind).toBe('new')
    expect(prospect?.contact).toEqual({
      kind: 'address',
      address: `editor@${prospect?.host}`,
      foundOn: `https://${prospect?.host}/contact`,
    })
    expect(view.segments[0]?.passView).toMatchObject({ kind: 'read', kept: view.prospects.length })
    const ask = await t.run(async (ctx) => {
      const workspace = await ctx.db.query('workspaces').first()
      const kept = await ctx.db.get(segmentId)
      if (workspace === null || kept === null) throw new Error('no workspace')
      const { prospectGoogleAsk } = await import('./core/prospects')
      return prospectGoogleAsk(ctx, workspace, kept, Date.now())
    })
    expect(ask.passOver).toContain(prospect?.domain)
  })

  it('keeps a session’s pick only when its address is published', async () => {
    const { contactFrom } = await import('./core/prospects')
    const published = [{ address: 'post@inn.no', foundOn: 'https://inn.no/kontakt' }]
    expect(
      contactFrom({ person: { name: 'Anne', role: 'Head of admissions', address: 'anne@inn.no' }, general: null }, published, [])
    ).toEqual({
      kind: 'address',
      address: 'post@inn.no',
      foundOn: 'https://inn.no/kontakt',
    })
    expect(
      contactFrom({ person: { name: 'Anne', role: 'Head of admissions', address: 'POST@inn.no' }, general: null }, published, [])
    ).toMatchObject({ kind: 'person', name: 'Anne', address: 'post@inn.no' })
    expect(contactFrom({ person: null, general: null }, [], ['https://inn.no/kontakt'])).toEqual({
      kind: 'form',
      url: 'https://inn.no/kontakt',
    })
    expect(contactFrom({ person: null, general: null }, [], [])).toBeNull()
  })

  it('refuses a second pass while one reads', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    await t.mutation(api.private.prospects.find, { segmentId })
    await expect(t.mutation(api.private.prospects.find, { segmentId })).rejects.toThrow('A prospect pass is already running.')
    await t.finishAllScheduledFunctions(() => {})
  })
})

describe('what becomes of a prospect (ADR 0020, decisions 6 to 8)', () => {
  it('drafts one email with a subject, then the operator writes, and its domain is closed for backlinks too once it says no', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    const [prospect] = (await findProspects(t, segmentId)).prospects
    if (prospect === undefined) throw new Error('kept no prospect')
    const text = await t.action(api.private.prospects.draftMessage, { prospectId: prospect._id })
    expect(text).toContain('Formstep')
    const drafted = await t.run(async (ctx) => ctx.db.get(prospect._id))
    expect(drafted?.message?.subject).toBe(`Client documents at ${prospect.name}`)
    await t.mutation(api.private.prospects.contacted, { prospectId: prospect._id, way: 'email' })
    await expect(t.action(api.private.prospects.draftMessage, { prospectId: prospect._id })).rejects.toThrow('one email a year')
    await t.mutation(api.private.prospects.saidNo, { prospectId: prospect._id })
    const backlinkAsk = await t.run(async (ctx) => {
      const workspace = await ctx.db.query('workspaces').first()
      if (workspace === null) throw new Error('no workspace')
      const { googleAsk } = await import('./core/backlinks')
      return googleAsk(ctx, workspace, Date.now())
    })
    expect(backlinkAsk.passOver).toContain(prospect.domain)
  })

  it('drafts at most the week’s budget of emails in seven days', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    const [prospect] = (await findProspects(t, segmentId)).prospects
    if (prospect === undefined) throw new Error('kept no prospect')
    await t.run(async (ctx) => {
      for (let index = 0; index < PROSPECT_MESSAGES_PER_WEEK; index += 1)
        await ctx.db.insert('prospects', {
          ...prospect,
          _id: undefined,
          _creationTime: undefined,
          url: `https://other-${index}.example/`,
          domain: `other-${index}.example`,
          message: { text: `Email ${index}`, subject: 'Hi', draftedAt: Date.now() - index * 60_000 },
        } as never)
    })
    await expect(t.action(api.private.prospects.draftMessage, { prospectId: prospect._id })).rejects.toThrow(
      `${PROSPECT_MESSAGES_PER_WEEK} messages were drafted in the last seven days`
    )
  })
})

describe('the weekly pass (ADR 0020, decision 3)', () => {
  it('reads the segment read longest ago, and none again within its week', async () => {
    const t = setup()
    const first = await oneSegment(t)
    const second = await t.mutation(api.private.prospects.saveSegment, {
      ...segment,
      who: 'Swedish colleges',
      language: 'sv',
      country: 'se',
    })
    await t.mutation(internal.internal.prospects.weekly, {})
    await t.finishAllScheduledFunctions(() => {})
    const read = async (id: Id<'segments'>) => (await t.run(async (ctx) => ctx.db.get(id)))?.pass?.kind
    expect([await read(first), await read(second)]).toEqual(['read', undefined])
  })
})

describe('one pass on Google at a time (ADR 0020, decision 3)', () => {
  /** A pass of this kind left waiting on the extension's search of Google. */
  async function waitingOnGoogle(
    t: Test,
    pass: { kind: 'backlinks'; workspaceId: Id<'workspaces'> } | { kind: 'segment'; segmentId: Id<'segments'> }
  ) {
    await t.run(async (ctx) => {
      const requestId = await ctx.db.insert('requests', {
        ask: { kind: 'search_google', queries: ['høgskole opptak'], passOver: [], known: [] },
        status: { kind: 'queued' },
        createdAt: Date.now(),
      })
      const running = { kind: 'running' as const, startedAt: Date.now(), requestId }
      if (pass.kind === 'backlinks') await ctx.db.patch(pass.workspaceId, { backlinkPass: running })
      else await ctx.db.patch(pass.segmentId, { pass: running })
    })
  }

  it('refuses a backlink pass and an AI answer pass by hand while a prospect pass waits on Google, and holds the weekly backlink pass', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    await t.mutation(api.private.aiAnswers.setQuestions, { questions: ['best form builder for colleges'] })
    const workspaceId = await t.run(async (ctx) => {
      const row = await ctx.db.query('workspaces').first()
      if (row === null) throw new Error('no workspace')
      await ctx.db.patch(row._id, { backlinkSearches: ['best intake form tools'] })
      return row._id
    })
    await waitingOnGoogle(t, { kind: 'segment', segmentId })
    await expect(t.mutation(api.private.backlinks.find, {})).rejects.toThrow(
      'A prospect pass is reading Google now. Find backlinks once it is done.'
    )
    await expect(t.mutation(api.private.aiAnswers.ask, {})).rejects.toThrow(
      'A prospect pass is reading Google now. Ask again once it is done.'
    )
    await t.mutation(internal.internal.backlinks.weekly, {})
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkPass).toBeUndefined()
  })

  it('refuses a prospect pass by hand while the backlink pass waits on Google, and holds the weekly one', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    const workspaceId = await t.run(async (ctx) => (await ctx.db.query('workspaces').first())?._id)
    if (workspaceId === undefined) throw new Error('no workspace')
    await waitingOnGoogle(t, { kind: 'backlinks', workspaceId })
    await expect(t.mutation(api.private.prospects.find, { segmentId })).rejects.toThrow(
      'The backlink pass is reading Google now. Find prospects once it is done.'
    )
    await t.mutation(internal.internal.prospects.weekly, {})
    expect((await t.run(async (ctx) => ctx.db.get(segmentId)))?.pass).toBeUndefined()
  })
})

describe('prospects in the inbox (ADR 0020, decision 9)', () => {
  it('lists the new ones after the backlinks, opens one whole, and leaves it once written to', async () => {
    const t = setup()
    const segmentId = await oneSegment(t)
    const [prospect] = (await findProspects(t, segmentId)).prospects
    if (prospect === undefined) throw new Error('kept no prospect')
    const inbox = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(inbox.items.at(-1)).toMatchObject({ kind: 'prospect', account: null })
    const open = await t.query(api.private.inbox.item, { item: { kind: 'prospect', id: prospect._id }, now: Date.now() })
    expect(open).toMatchObject({ kind: 'prospect', segment: { who: segment.who, language: 'no' } })
    await t.mutation(api.private.prospects.contacted, { prospectId: prospect._id, way: 'email' })
    expect(await t.query(api.private.inbox.item, { item: { kind: 'prospect', id: prospect._id }, now: Date.now() })).toBeNull()
  })
})
