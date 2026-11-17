import { describe, expect, it } from 'vitest'
import { byChecklistRank } from './checklist'

describe('byChecklistRank', () => {
  it('puts a missing key first, then a connection, then a page to visit, the oldest first among equals', () => {
    const items = [
      { title: 'visit', action: { kind: 'visit' as const }, createdAt: 1 },
      { title: 'connect', action: { kind: 'connect_account' as const }, createdAt: 2 },
      { title: 'key, newer', action: { kind: 'set_provider_key' as const }, createdAt: 4 },
      { title: 'key, older', action: { kind: 'set_provider_key' as const }, createdAt: 3 },
      { title: 'by hand', createdAt: 0 },
    ]
    expect([...items].sort(byChecklistRank).map((item) => item.title)).toEqual(['key, older', 'key, newer', 'connect', 'by hand', 'visit'])
  })
})
