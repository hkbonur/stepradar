import { SEGMENT_CHAT_LIMITS } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type Test = ReturnType<typeof setup>

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-06T09:00:00Z'), toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

const segment = {
  who: 'Norwegian university colleges',
  need: 'Admissions collect documents and consent from applicants by hand.',
  language: 'no',
  country: 'no',
  searches: ['høgskole opptak dokumentasjon'],
  signs: ['An application with documents to upload'],
  writeTo: 'The head of admissions',
  approach: 'Open with the documents their application asks for.',
}

/** A message to the segment chat, answered (mock mode: asks back on the first message, proposes one segment named after each later one). */
async function say(t: Test, message: string) {
  await t.mutation(api.private.segmentChat.send, { message })
  await t.finishAllScheduledFunctions(() => {})
  vi.setSystemTime(Date.now() + 1000)
  return t.query(api.private.segmentChat.turns, {})
}

async function proposals(t: Test) {
  return (await t.query(api.private.prospects.list, { now: Date.now() })).proposals
}

describe('the segment chat (ADR 0022, decisions 1 to 3)', () => {
  it('answers a first message with questions, then stores each segment it proposes as a proposed segment the operator keeps', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    const [first] = await say(t, 'Where would you start?')
    expect(first?.answer).toMatchObject({ kind: 'answered', questions: ['Who buys it today?'], proposed: [] })
    const [, second] = await say(t, 'Law firms that onboard clients')
    const [proposed] = await proposals(t)
    if (proposed === undefined) throw new Error('proposed none')
    expect(proposed).toMatchObject({ who: 'Organizations the operator named: Law firms that onboard clients', likelihood: 0.6 })
    expect(second?.answer).toMatchObject({ kind: 'answered', proposed: [{ who: proposed.who, proposalId: proposed._id }] })
    const { who, need, language, country, searches, signs, writeTo, approach } = proposed
    await t.mutation(api.private.prospects.saveSegment, {
      proposalId: proposed._id,
      who,
      need,
      language,
      country,
      searches,
      signs,
      writeTo,
      approach,
    })
    const view = await t.query(api.private.prospects.list, { now: Date.now() })
    expect(view.proposals).toEqual([])
    expect(view.segments[0]).toMatchObject({ who, judged: { likelihood: 0.6 } })
  })

  it('revises the proposed segment the operator asked to change, in place, and drops the one they asked to drop', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    await say(t, 'Where would you start?')
    await say(t, 'Law firms')
    const [before] = await proposals(t)
    await say(t, 'Change it to small law firms')
    const after = await proposals(t)
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ _id: before?._id, who: 'Organizations the operator named: Change it to small law firms' })
    const turns = await say(t, 'Drop that one')
    expect(turns.at(-1)?.answer).toMatchObject({ kind: 'answered', proposed: [], dropped: [after[0]?.who] })
    expect(await proposals(t)).toEqual([])
  })

  it('stores a revision as a new proposed segment when the one it revises was dropped while Claude answered', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    await say(t, 'Where would you start?')
    const turns = await say(t, 'Law firms')
    const [gone] = await proposals(t)
    const turn = turns.at(-1)
    if (gone === undefined || turn === undefined) throw new Error('proposed none')
    await t.mutation(api.private.prospects.dropProposal, { proposalId: gone._id })
    await t.mutation(internal.internal.segmentChat.keep, {
      turnId: turn._id,
      message: 'Small law firms, then.',
      questions: [],
      proposals: [{ segment: { ...segment, likelihood: 0.5, why: 'They onboard every client by hand.' }, revises: gone._id }],
      drop: [gone._id],
    })
    const [stored] = await proposals(t)
    expect(stored).toMatchObject({ who: segment.who, likelihood: 0.5 })
    expect(stored?._id).not.toBe(gone._id)
  })

  it('proposes no kind a kept segment names, and a research leaves what the chat proposed', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    await say(t, 'Where would you start?')
    await t.mutation(api.private.prospects.saveSegment, { ...segment, who: 'Organizations the operator named: Clinics' })
    const turns = await say(t, 'Clinics')
    expect(turns.at(-1)?.answer).toMatchObject({ kind: 'answered', proposed: [] })
    await say(t, 'Driving schools')
    await t.mutation(api.private.prospects.research, {})
    await t.finishAllScheduledFunctions(() => {})
    const left = await proposals(t)
    expect(left.map((proposal) => proposal.who)).toContain('Organizations the operator named: Driving schools')
    expect(left.filter((proposal) => proposal.turnId === undefined).length).toBeGreaterThan(0)
  })

  it('takes one message at a time, none empty or too long, and starts over without the proposed segments', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    await expect(t.mutation(api.private.segmentChat.send, { message: '  ' })).rejects.toThrow('Write what you want to ask')
    await expect(t.mutation(api.private.segmentChat.send, { message: 'x'.repeat(SEGMENT_CHAT_LIMITS.message + 1) })).rejects.toThrow(
      `at most ${SEGMENT_CHAT_LIMITS.message} characters`
    )
    await t.mutation(api.private.segmentChat.send, { message: 'Where would you start?' })
    await expect(t.mutation(api.private.segmentChat.send, { message: 'And then?' })).rejects.toThrow('Claude is still answering')
    await t.finishAllScheduledFunctions(() => {})
    vi.setSystemTime(Date.now() + 1000)
    await say(t, 'Law firms')
    await t.mutation(api.private.segmentChat.startOver, {})
    expect(await t.query(api.private.segmentChat.turns, {})).toEqual([])
    expect(await proposals(t)).toHaveLength(1)
  })
})

describe('a segment’s results (ADR 0022, decision 4)', () => {
  it('counts what the operator marks on the prospects they wrote to, and keeps it once one is let go', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    const segmentId = await t.mutation(api.private.prospects.saveSegment, segment)
    await t.mutation(api.private.prospects.find, { segmentId })
    await t.finishAllScheduledFunctions(() => {})
    const found = (await t.query(api.private.prospects.list, { now: Date.now() })).prospects
    const [first, second] = found
    if (first === undefined || second === undefined) throw new Error('kept too few prospects')
    await expect(t.mutation(api.private.prospects.heard, { prospectId: first._id, heard: 'wrote_back' })).rejects.toThrow(
      'Only a prospect you wrote to'
    )
    await t.mutation(api.private.prospects.contacted, { prospectId: first._id, way: 'email' })
    await t.mutation(api.private.prospects.contacted, { prospectId: second._id, way: 'form' })
    await t.mutation(api.private.prospects.heard, { prospectId: first._id, heard: 'wrote_back' })
    await t.mutation(api.private.prospects.heard, { prospectId: first._id, heard: 'signed_up' })
    await t.mutation(api.private.prospects.heard, { prospectId: second._id, heard: 'wrote_back' })
    await t.mutation(api.private.prospects.heard, { prospectId: second._id, heard: null })
    await t.mutation(api.private.prospects.letGo, { prospectId: first._id })
    const [listed] = (await t.query(api.private.prospects.list, { now: Date.now() })).segments
    expect(listed?.results).toEqual({
      found: found.length,
      waiting: found.length - 2,
      writtenTo: 2,
      wroteBack: 1,
      signedUp: 1,
      saidNo: 0,
    })
  })
})
