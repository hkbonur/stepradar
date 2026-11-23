import { describe, expect, it } from 'vitest'
import { byChecklistOrder } from './checklist'

describe('byChecklistOrder', () => {
  it('lists open items the oldest first', () => {
    const items = [
      { title: 'newer', createdAt: 4 },
      { title: 'older', createdAt: 1 },
      { title: 'between', createdAt: 2 },
    ]
    expect([...items].sort(byChecklistOrder).map((item) => item.title)).toEqual(['older', 'between', 'newer'])
  })
})
