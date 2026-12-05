import { describe, expect, it } from 'vitest'
import { READ_GRACE_MS, claimBatch, heldAsks } from '../src/held-asks'

const a = { id: 'a' }
const b = { id: 'b' }

describe('heldAsks', () => {
  it('names an ask no subagent read in time, once', () => {
    const asks = heldAsks()
    asks.handOver([a, b], 0)
    asks.read('b')
    expect(asks.takeUnread(READ_GRACE_MS - 1)).toEqual([])
    expect(asks.takeUnread(READ_GRACE_MS)).toEqual([a])
    expect(asks.takeUnread(READ_GRACE_MS * 10)).toEqual([])
    expect(asks.read('a')).toEqual(a)
  })

  it('names an ask again once it is handed over again', () => {
    const asks = heldAsks()
    asks.handOver([a], 0)
    asks.takeUnread(READ_GRACE_MS)
    asks.handOver([a], 400_000)
    expect(asks.takeUnread(400_000 + READ_GRACE_MS)).toEqual([a])
  })

  it('neither gives nor names an ask once it is settled', () => {
    const asks = heldAsks()
    asks.handOver([a], 0)
    expect(asks.isSettled('a')).toBe(false)
    asks.settle('a')
    expect(asks.isSettled('a')).toBe(true)
    expect(asks.read('a')).toBeNull()
    expect(asks.takeUnread(READ_GRACE_MS)).toEqual([])
  })
})

describe('claimBatch', () => {
  const c = { id: 'c' }
  const claims =
    (...outcomes: ({ id: string } | null | Error)[]) =>
    async () => {
      const outcome = outcomes.shift() ?? null
      if (outcome instanceof Error) throw outcome
      return outcome
    }

  it('claims what already waits, up to the most one wait hands over', async () => {
    const held = heldAsks()
    expect(await claimBatch(a, claims(b, c), held, { max: 2, now: () => 0 })).toEqual([a, b])
    expect(await claimBatch(a, claims(null, c), heldAsks(), { max: 6, now: () => 0 })).toEqual([a])
    expect(held.read('b')).toEqual(b)
  })

  it('hands over the asks it claimed when a later claim fails', async () => {
    const held = heldAsks()
    expect(await claimBatch(a, claims(b, new Error('fetch failed'), c), held, { max: 6, now: () => 0 })).toEqual([a, b])
    expect(held.takeUnread(READ_GRACE_MS)).toEqual([a, b])
  })
})
