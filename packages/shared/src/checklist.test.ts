import { describe, expect, it } from 'vitest'
import { byChecklistRank } from './checklist'

describe('byChecklistRank', () => {
  it('puts a connection first, then a page to visit, the oldest first among equals', () => {
    const items = [
      { title: 'visit', action: { kind: 'visit' as const }, createdAt: 1 },
      { title: 'connect, newer', action: { kind: 'connect_account' as const }, createdAt: 4 },
      { title: 'connect, older', action: { kind: 'connect_account' as const }, createdAt: 3 },
      { title: 'by hand', createdAt: 0 },
    ]
    expect([...items].sort(byChecklistRank).map((item) => item.title)).toEqual(['connect, older', 'connect, newer', 'by hand', 'visit'])
  })
})
