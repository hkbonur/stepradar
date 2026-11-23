import { describe, expect, it } from 'vitest'
import { dayKey, instantAt } from './dates'

const iso = (at: number) => new Date(at).toISOString()

describe('dates', () => {
  it('resolves a local hour to an instant and back', () => {
    const at = instantAt('2026-10-09', 9, 'Europe/Oslo')
    expect(iso(at)).toBe('2026-10-09T07:00:00.000Z')
    expect(dayKey(at, 'Europe/Oslo')).toBe('2026-10-09')
  })
  it('resolves a local hour on the day the clocks change west of UTC', () => {
    expect(iso(instantAt('2026-11-01', 7, 'America/Los_Angeles'))).toBe('2026-11-01T15:00:00.000Z')
    expect(iso(instantAt('2026-03-08', 7, 'America/Los_Angeles'))).toBe('2026-03-08T14:00:00.000Z')
  })

  it('resolves a local hour on either side of a DST change', () => {
    expect(iso(instantAt('2026-10-09', 18, 'Europe/Oslo'))).toBe('2026-10-09T16:00:00.000Z')
    expect(iso(instantAt('2026-11-02', 0, 'Europe/Oslo'))).toBe('2026-11-01T23:00:00.000Z')
    expect(iso(instantAt('2026-11-02', 23, 'Europe/Oslo'))).toBe('2026-11-02T22:00:00.000Z')
  })
})
