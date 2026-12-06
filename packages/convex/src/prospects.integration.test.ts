import { PROSPECT_MESSAGES_PER_WEEK, SEGMENT_ANGLES } from '@stepradar/shared'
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
  signs: ['An application with documents to upload'],
  writeTo: 'The head of admissions',
  approach: 'Open with the documents their application asks for.',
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
  it('saves a segment tidied, and refuses one without searches or with an unknown language', async () => {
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
  })

  it('reads a segment saved before ADR 0021 as saying no signs, nobody to write to and no approach', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    await t.run(async (ctx) => {
      const { signs: _signs, writeTo: _writeTo, approach: _approach, ...old } = segment
      await ctx.db.insert('segments', { workspaceId, ...old, searches: ['høgskole opptak'], createdAt: Date.now() })
    })
    const [listed] = (await t.query(api.private.prospects.list, { now: Date.now() })).segments
    expect(listed?.text).toMatchObject({ signs: [], writeTo: '', approach: '' })
  })
})

describe('segment research (ADR 0021, decisions 1 to 3)', () => {
  /** Research segments, run to its end (mock mode: one candidate an explorer, judged less likely in the order explored). */
  async function research(t: Test) {
    await t.mutation(api.private.prospects.research, {})
    await t.finishAllScheduledFunctions(() => {})
    return t.query(api.private.prospects.list, { now: Date.now() })
  }

  it('keeps what every explorer proposed as proposed segments, the most likely first, and searches for none', async () => {
    const t = setup()
    await workspace(t)
    const view = await research(t)
    expect(view.research).toMatchObject({ kind: 'done', siteRead: expect.any(Boolean) })
    expect(view.proposals).toHaveLength(SEGMENT_ANGLES.length)
    expect(view.proposals.map((proposal) => proposal.likelihood)).toEqual([0.9, 0.8, 0.7, 0.6].map((value) => expect.closeTo(value)))
    expect(view.proposals[0]).toMatchObject({ who: 'Accounting firms with small teams', signs: ['A list of documents new clients send'] })
    expect(view.segments).toEqual([])
    expect(await t.run(async (ctx) => ctx.db.query('requests').collect())).toEqual([])
  })

  it('keeps a proposed segment as the operator edited it, with the judge’s reason, drops another, and replaces the rest at the next research', async () => {
    const t = setup()
    await workspace(t)
    const [first, second] = (await research(t)).proposals
    if (first === undefined || second === undefined) throw new Error('proposed too few')
    const { who, need, language, country, searches, signs, writeTo, approach } = first
    await t.mutation(api.private.prospects.saveSegment, {
      proposalId: first._id,
      who,
      need,
      language,
      country,
      searches,
      signs,
      writeTo,
      approach: `${approach} Ask how they collect them today.`,
    })
    await t.mutation(api.private.prospects.dropProposal, { proposalId: second._id })
    const kept = await t.query(api.private.prospects.list, { now: Date.now() })
    expect(kept.segments).toHaveLength(1)
    expect(kept.segments[0]).toMatchObject({ who, judged: { likelihood: first.likelihood, why: first.why } })
    expect(kept.segments[0]?.text.approach).toContain('Ask how they collect them today.')
    expect(kept.proposals.map((proposal) => proposal.who)).not.toContain(second.who)
    const again = await research(t)
    expect(again.proposals.map((proposal) => proposal.who)).not.toContain(who)
    expect(again.proposals).toHaveLength(SEGMENT_ANGLES.length - 1)
    await expect(t.mutation(api.private.prospects.dropProposal, { proposalId: first._id })).rejects.toThrow('This proposed segment is gone')
  })

  it('keeps the judge’s verdicts only for candidates that exist, one per kind, and none a saved segment names', async () => {
    const { proposalsFrom } = await import('./core/segmentResearch')
    const candidate = (who: string) => ({ ...segment, who })
    const verdict = (index: number, likelihood: number) => ({ candidate: index, likelihood, why: 'because' })
    const proposals = proposalsFrom(
      [candidate('Colleges'), candidate('colleges '), candidate('Clinics'), candidate('Law firms')],
      [verdict(0, 0.5), verdict(1, 0.9), verdict(2, 0.7), verdict(3, 0.8), verdict(9, 1)],
      [{ who: 'law firms' }]
    )
    expect(proposals.map(({ who, likelihood }) => [who, likelihood])).toEqual([
      ['colleges ', 0.9],
      ['Clinics', 0.7],
    ])
  })

  it('researches by itself once, when the workspace keeps no segment and never researched', async () => {
    const t = setup()
    await workspace(t)
    await t.mutation(internal.internal.prospects.weekly, {})
    await t.finishAllScheduledFunctions(() => {})
    const first = await t.query(api.private.prospects.list, { now: Date.now() })
    expect(first.proposals).toHaveLength(SEGMENT_ANGLES.length)
    for (const proposal of first.proposals) await t.mutation(api.private.prospects.dropProposal, { proposalId: proposal._id })
    await t.mutation(internal.internal.prospects.weekly, {})
    await t.finishAllScheduledFunctions(() => {})
    expect((await t.query(api.private.prospects.list, { now: Date.now() })).proposals).toEqual([])
  })

  it('refuses a second research while one runs', async () => {
    const t = setup()
    await workspace(t)
    await t.mutation(api.private.prospects.research, {})
    await expect(t.mutation(api.private.prospects.research, {})).rejects.toThrow('Claude is researching segments already.')
    await t.finishAllScheduledFunctions(() => {})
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
    expect(prospect).toMatchObject({
      evidence: 'We tested the tools teams use to collect what they need from clients.',
      approach: expect.stringContaining('Open with the documents'),
      people: [],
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

  it('keeps the people a session read only when their address is published, the first as the contact', async () => {
    const { contactFrom } = await import('./core/prospects')
    const foundOn = 'https://inn.no/kontakt'
    const published = ['post@inn.no', 'anne@inn.no', 'bjarte@inn.no'].map((address) => ({ address, foundOn }))
    const person = (name: string, address: string) => ({ name, role: 'Head of admissions', address, why: 'Runs admissions.' })
    expect(contactFrom({ people: [person('Guessed', 'guessed@inn.no')], general: null }, published, [])).toEqual({
      contact: { kind: 'address', address: 'post@inn.no', foundOn },
      people: [],
    })
    const read = {
      people: [person('Guessed', 'guessed@inn.no'), person('Anne', 'ANNE@inn.no'), person('Bjarte', 'bjarte@inn.no')],
      general: null,
    }
    expect(contactFrom(read, published, [])).toEqual({
      contact: { kind: 'person', name: 'Anne', role: 'Head of admissions', address: 'anne@inn.no', foundOn },
      people: [
        { name: 'Anne', role: 'Head of admissions', address: 'anne@inn.no', foundOn, why: 'Runs admissions.' },
        { name: 'Bjarte', role: 'Head of admissions', address: 'bjarte@inn.no', foundOn, why: 'Runs admissions.' },
      ],
    })
    expect(contactFrom({ people: [], general: null }, [], [foundOn])).toEqual({ contact: { kind: 'form', url: foundOn }, people: [] })
    expect(contactFrom({ people: [], general: null }, [], [])).toBeNull()
  })

  it('keeps a page as fitting only with its evidence on the page, and a judged one only when the judge keeps it at the fit', async () => {
    const { keepProspectOf, keepJudgedOf } = await import('./core/prospects')
    const text = 'Søk opptak. Last opp vitnemål og dokumentasjon innen 15. april.'
    const read = { ownSite: true, name: 'INN', does: 'A college.', sellsRival: false, fit: 0.8, why: 'Applicants upload documents.' }
    expect(keepProspectOf({ ...read, evidence: 'last opp vitnemål og dokumentasjon innen 15. april' }, text)).toEqual({ outcome: 'kept' })
    expect(keepProspectOf({ ...read, evidence: 'Upload your diploma and documents by 15 April' }, text)).toMatchObject({
      outcome: 'not_kept',
      why: expect.stringContaining('not on the page as quoted'),
    })
    expect(keepProspectOf({ ...read, evidence: '' }, text)).toMatchObject({ outcome: 'not_kept' })
    const verdict = { keep: true, fit: 0.7, why: 'Admissions collect documents.', approach: 'Open with the deadline.' }
    expect(keepJudgedOf(verdict)).toEqual({ outcome: 'kept' })
    expect(keepJudgedOf({ ...verdict, keep: false })).toEqual({ outcome: 'not_kept', why: 'Judged out: Admissions collect documents.' })
    // A fit just under the bar is said as it is, never rounded up to the bar.
    expect(keepJudgedOf({ ...verdict, fit: 0.55 })).toEqual({
      outcome: 'not_kept',
      why: 'Judged at fit 0.55: Admissions collect documents.',
    })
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
