import { describe, expect, it } from 'vitest'
import { answerOfferProblems, byBacklinkPriority, foundLess, isRoundUp, namesWord } from './backlink-outreach'

const at = (query: string, position: number, competitorsOnPage?: string[]) => ({
  google: { query, position },
  trafficRank: { kind: 'outside' as const },
  ...(competitorsOnPage === undefined ? {} : { competitorsOnPage }),
})

describe('round-ups (ADR 0014, the operator’s answers of 2026-12-05)', () => {
  it('is one by its search before it is read, and by the competitors its page names after', () => {
    expect(isRoundUp(at('Tally alternatives', 4), ['Tally'])).toBe(true)
    expect(isRoundUp(at('best intake tools', 1), ['Tally'])).toBe(false)
    expect(isRoundUp(at('best intake tools', 1, ['Typeform']), ['Tally', 'Typeform'])).toBe(true)
    expect(isRoundUp(at('totally free forms', 1), ['Tally'])).toBe(false)
    // A search is typed in any case; a page writes the name as the product does.
    expect(isRoundUp(at('tally alternatives', 4), ['Tally'])).toBe(true)
    expect(namesWord('Tally up the receipts each month.', 'Tally', true)).toBe(true)
    expect(namesWord('We tally up the receipts each month.', 'Tally', true)).toBe(false)
  })

  it('reads and lists round-ups first, then by Google’s position', () => {
    const items = [at('best intake tools', 1), at('Tally alternatives', 6), at('forms for accountants', 2)]
    expect(items.sort(byBacklinkPriority(['Tally'])).map((item) => item.google.query)).toEqual([
      'Tally alternatives',
      'best intake tools',
      'forms for accountants',
    ])
  })
})

describe('what a live backlink lost', () => {
  it('lost the link, even to a bare mention, or the mention', () => {
    expect(foundLess({ kind: 'linked', rel: 'followed' }, { kind: 'linked', rel: 'nofollow' })).toBe(false)
    expect(foundLess({ kind: 'linked', rel: 'followed' }, { kind: 'mention' })).toBe(true)
    expect(foundLess({ kind: 'mention' }, { kind: 'linked', rel: 'ugc' })).toBe(false)
    expect(foundLess({ kind: 'mention' }, null)).toBe(true)
  })
})

describe('what an answer to a site never offers', () => {
  it('names no sum and no link in return, and lets a plain no through', () => {
    expect(answerOfferProblems('Happy to pay $50 for it.')).toHaveLength(1)
    expect(answerOfferProblems('We could do a reciprocal link.')).toHaveLength(1)
    expect(answerOfferProblems('We only ask to be listed if it helps your readers.')).toEqual([])
  })
})
