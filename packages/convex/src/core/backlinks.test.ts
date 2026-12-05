import { describe, expect, it } from 'vitest'
import type { BacklinkPageRead } from '../providers/classifier'
import { keepOf } from './backlinks'

const READ: BacklinkPageRead = {
  kind: 'tool_list',
  owner: 'FigsFlow',
  ownerSellsRival: false,
  fit: 0.8,
  why: 'Accounting firms choosing software for client work.',
  where: 'An entry under client intake',
  competitorsNamed: ['Content Snare'],
  updated: '27 Nov 2026',
  earnsCommissions: false,
  takesNoSubmissions: false,
  selfServe: false,
}

const NOT_ON_PAGE = { links: false, names: false }

describe('the keep rule (ADR 0014, decisions 4 and 8)', () => {
  it('keeps a list of tools that fits, and a page naming the sponsor without a link as a mention whatever its fit', () => {
    expect(keepOf(READ, NOT_ON_PAGE)).toEqual({ outcome: 'kept', kind: 'tool_list' })
    expect(keepOf({ ...READ, kind: 'directory', fit: 0.2 }, { links: false, names: true })).toEqual({ outcome: 'kept', kind: 'mention' })
    expect(keepOf({ ...READ, kind: 'other' }, { links: false, names: true }).outcome).toBe('not_kept')
  })

  it('passes over a closed site, a rival’s page, a page linking the sponsor, another kind of page and a low fit, in that order', () => {
    expect(keepOf({ ...READ, takesNoSubmissions: true, ownerSellsRival: true }, NOT_ON_PAGE).outcome).toBe('closed')
    expect(keepOf({ ...READ, ownerSellsRival: true }, { links: true, names: true })).toEqual({
      outcome: 'rival',
      why: 'FigsFlow sells a rival.',
    })
    expect(keepOf(READ, { links: true, names: true }).outcome).toBe('linked')
    expect(keepOf({ ...READ, kind: 'other' }, NOT_ON_PAGE).outcome).toBe('not_kept')
    expect(keepOf({ ...READ, fit: 0.5 }, NOT_ON_PAGE)).toEqual({
      outcome: 'not_kept',
      why: 'Fit 0.5: Accounting firms choosing software for client work.',
    })
  })
})
