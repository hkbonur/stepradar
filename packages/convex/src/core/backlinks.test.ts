import { describe, expect, it } from 'vitest'
import type { BacklinkPageRead } from '../providers/classifier'
import { liveFound } from './backlinkLive'
import { keepOf } from './backlinks'

const READ: BacklinkPageRead = {
  kind: 'tool_list',
  owner: 'FigsFlow',
  ownerSells: 'nothing',
  fit: 0.8,
  why: 'Accounting firms choosing software for client work.',
  where: 'An entry under client intake',
  competitorsNamed: ['Content Snare'],
  updated: '27 Nov 2026',
  earnsCommissions: false,
  takesNoSubmissions: false,
  selfServe: false,
}

const NOT_ON_PAGE = { link: null, names: false }

describe('the keep rule (ADR 0014, decisions 4 and 8)', () => {
  it('keeps a list of tools that fits, and a page naming the sponsor without a link as a mention whatever its fit', () => {
    expect(keepOf(READ, NOT_ON_PAGE)).toEqual({ outcome: 'kept', kind: 'tool_list' })
    expect(keepOf({ ...READ, kind: 'directory', fit: 0.2 }, { link: null, names: true })).toEqual({ outcome: 'kept', kind: 'mention' })
    expect(keepOf({ ...READ, kind: 'other' }, { link: null, names: true }).outcome).toBe('not_kept')
  })

  it('passes over a closed site, a rival’s page, a page linking the sponsor, another kind of page and a low fit, in that order', () => {
    expect(keepOf({ ...READ, takesNoSubmissions: true, ownerSells: 'rival' }, NOT_ON_PAGE).outcome).toBe('closed')
    expect(keepOf({ ...READ, ownerSells: 'rival' }, { link: 'followed', names: true })).toEqual({
      outcome: 'rival',
      why: 'FigsFlow sells a rival.',
    })
    expect(keepOf(READ, { link: 'followed', names: true }).outcome).toBe('linked')
    expect(keepOf({ ...READ, kind: 'other' }, NOT_ON_PAGE).outcome).toBe('not_kept')
    expect(keepOf({ ...READ, fit: 0.5 }, NOT_ON_PAGE)).toEqual({
      outcome: 'not_kept',
      why: 'Fit 0.5: Accounting firms choosing software for client work.',
    })
  })

  it('passes over a page whose owner sells a suite that does the job unless it names the sponsor, and keeps one whose owner sells other software (ADR 0019)', () => {
    expect(keepOf({ ...READ, owner: 'Karbon', ownerSells: 'suite' }, NOT_ON_PAGE)).toEqual({
      outcome: 'rival',
      why: 'Karbon sells a suite that does this job: its own pages sell the suite first.',
    })
    expect(keepOf({ ...READ, ownerSells: 'software' }, NOT_ON_PAGE)).toEqual({ outcome: 'kept', kind: 'tool_list' })
    // A suite's page that names the sponsor already is a mention: it added a tool it did not make.
    expect(keepOf({ ...READ, ownerSells: 'suite' }, { link: null, names: true })).toEqual({ outcome: 'kept', kind: 'mention' })
  })
})

describe('what the live check finds (ADR 0014, decision 6)', () => {
  it('goes live on a link with its rel, on the name for a page kept for something else, and only on a link for a mention', () => {
    expect(liveFound({ link: 'nofollow', names: true }, 'tool_list')).toEqual({ kind: 'linked', rel: 'nofollow' })
    expect(liveFound({ link: null, names: true }, 'tool_list')).toEqual({ kind: 'mention' })
    expect(liveFound({ link: null, names: true }, 'mention')).toBeNull()
    expect(liveFound({ link: 'followed', names: true }, 'mention')).toEqual({ kind: 'linked', rel: 'followed' })
  })
})
