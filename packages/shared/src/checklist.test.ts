import { describe, expect, it } from 'vitest'
import { byChecklistRank } from './checklist'

describe('byChecklistRank', () => {
  it('puts a page to visit and a step by hand first, the oldest first among equals, then learning a voice', () => {
    const items = [
      { title: 'voice', action: { kind: 'learn_voice' as const }, createdAt: 0 },
      { title: 'visit, newer', action: { kind: 'visit' as const }, createdAt: 4 },
      { title: 'visit, older', action: { kind: 'visit' as const }, createdAt: 1 },
      { title: 'by hand', createdAt: 2 },
    ]
    expect([...items].sort(byChecklistRank).map((item) => item.title)).toEqual(['visit, older', 'by hand', 'visit, newer', 'voice'])
  })
})
