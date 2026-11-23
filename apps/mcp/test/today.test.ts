import { describe, expect, it } from 'vitest'
import { todayText, type WaitingToday } from '../src/today'

const EMPTY: WaitingToday = {
  drafts: { shown: [], total: 0 },
  comments: { shown: [], total: 0 },
  switchers: { shown: [], total: 0 },
  checklist: { total: 0, first: null },
}

describe('todayText', () => {
  it('lists what waits with the ids a tool acts on, and how many are left out', () => {
    const today: WaitingToday = {
      ...EMPTY,
      drafts: { shown: [{ id: 'r1', line: 'Onur on Reddit in r/n8n: "Which form tool?"; draft "Try a form step."' }], total: 3 },
      checklist: { total: 1, first: 'Read the rules of r/n8n' },
    }
    expect(todayText(today)).toBe(
      [
        'Drafts waiting for the operator: 3 (1 of 3 shown)',
        '- r1 · Onur on Reddit in r/n8n: "Which form tool?"; draft "Try a form step."',
        '',
        'Checklist: 1 open, first: Read the rules of r/n8n',
      ].join('\n')
    )
  })

  it('says when nothing waits', () => {
    expect(todayText(EMPTY)).toBe('Nothing waits on the operator.')
  })
})
