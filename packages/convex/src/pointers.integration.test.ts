import { DAY_MS, POINTERS } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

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

describe('pointers (ADR 0022, decision 5)', () => {
  it('say that no segment is kept, then which prospects were not heard from, which segment answers and which stays silent', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    const pointers = () => t.query(api.private.pointers.list, { now: Date.now() })
    expect(await pointers()).toEqual([{ kind: 'no_segment', proposed: 0 }])

    const segmentId = await t.mutation(api.private.prospects.saveSegment, segment)
    await t.mutation(api.private.prospects.find, { segmentId })
    await t.finishAllScheduledFunctions(() => {})
    const [first, second] = (await t.query(api.private.prospects.list, { now: Date.now() })).prospects
    if (first === undefined || second === undefined) throw new Error('kept too few prospects')
    await t.mutation(api.private.prospects.contacted, { prospectId: first._id, way: 'email' })
    await t.mutation(api.private.prospects.contacted, { prospectId: second._id, way: 'email' })
    expect(await pointers()).toEqual([])

    vi.setSystemTime(Date.now() + (POINTERS.unheardDays + 1) * DAY_MS)
    expect(await pointers()).toEqual([{ kind: 'unheard', count: 2 }])

    // Enough of the segment written to long ago, with nothing heard and some let go since: it stays silent.
    await t.run(async (ctx) => {
      const row = await ctx.db.get(first._id)
      if (row === null) throw new Error('the prospect is gone')
      const { _id, _creationTime, ...kept } = row
      for (let index = 0; index < POINTERS.silentAfter; index += 1)
        await ctx.db.insert('prospects', {
          ...kept,
          url: `${kept.url}?copy=${index}`,
          status: { kind: 'let_go', at: Date.now(), contacted: { at: Date.now() - 30 * DAY_MS, way: 'email' } },
        })
    })
    expect(await pointers()).toEqual([
      { kind: 'unheard', count: 2 },
      { kind: 'silent', segmentId, who: segment.who, writtenTo: POINTERS.silentAfter + 2 },
    ])

    await t.mutation(api.private.prospects.heard, { prospectId: first._id, heard: 'wrote_back' })
    const [answers, unheard, ...rest] = await pointers()
    expect(answers).toMatchObject({ kind: 'answers', segmentId, who: segment.who, results: { wroteBack: 1, signedUp: 0 } })
    expect(unheard).toEqual({ kind: 'unheard', count: 1 })
    expect(rest).toEqual([])
  })
})
