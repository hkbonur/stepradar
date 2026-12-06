import { describe, expect, it } from 'vitest'
import {
  evidenceOnPage,
  fitProposedSegment,
  segmentProblem,
  segmentResultsOf,
  segmentResultsWords,
  type ProspectStanding,
  type SegmentText,
} from './prospects'

const segment: SegmentText = {
  who: 'Norwegian university colleges',
  need: 'Admissions collect documents and consent from applicants by hand.',
  language: 'no',
  country: 'no',
  searches: ['høgskole opptak dokumentasjon'],
  signs: ['An application with documents to upload'],
  writeTo: 'The head of admissions',
  approach: 'Open with the documents their application asks for.',
}

describe('evidence on a page (ADR 0021, decision 5)', () => {
  const page = 'Søk opptak\n\nLast opp  vitnemål og dokumentasjon – innen 15. april. Vi svarer “så raskt vi kan”.'

  it('finds the page’s own words whatever their case, spacing, dashes and quote marks', () => {
    expect(evidenceOnPage('last opp vitnemål og dokumentasjon - innen 15. april.', page)).toBe(true)
    expect(evidenceOnPage('Vi svarer "så raskt vi kan"', page)).toBe(true)
  })

  it('refuses words the page does not say, and a quote too short to say anything', () => {
    expect(evidenceOnPage('Upload your diploma and documents by 15 April.', page)).toBe(false)
    expect(evidenceOnPage('Søk opptak', page)).toBe(false)
    expect(evidenceOnPage('', page)).toBe(false)
  })
})

describe('a segment’s signs, who to write to and approach (ADR 0021, decision 3)', () => {
  it('takes a segment with them and one without, and refuses too many or too long', () => {
    expect(segmentProblem(segment)).toBeNull()
    expect(segmentProblem({ ...segment, signs: [], writeTo: '', approach: '' })).toBeNull()
    expect(segmentProblem({ ...segment, signs: ['a', 'b', 'c', 'd', 'e'] })).toBe('Keep to 4 signs.')
    expect(segmentProblem({ ...segment, approach: 'x'.repeat(301) })).toBe('Keep the approach to 300 characters.')
  })

  it('cuts a proposed segment to fit', () => {
    const fit = fitProposedSegment({ ...segment, signs: ['a', 'b', 'c', 'd', 'e', 'y'.repeat(121)], writeTo: 'z'.repeat(200) })
    expect(fit?.signs).toEqual(['a', 'b', 'c', 'd'])
    expect(fit?.writeTo).toHaveLength(120)
  })
})

describe('a segment’s results (ADR 0022, decision 4)', () => {
  const standings: ProspectStanding[] = [
    { kind: 'new' },
    { kind: 'contacted' },
    { kind: 'contacted', heard: { kind: 'wrote_back' } },
    { kind: 'let_go', contacted: { heard: { kind: 'signed_up' } } },
    { kind: 'let_go', contacted: null },
    { kind: 'said_no' },
  ]

  it('counts a signup as having written back, a no as written to, and one let go unwritten as neither', () => {
    const results = segmentResultsOf(standings.map((status) => ({ status })))
    expect(results).toEqual({ found: 6, waiting: 1, writtenTo: 4, wroteBack: 2, signedUp: 1, saidNo: 1 })
    expect(segmentResultsWords(results)).toBe('6 found · 1 to write to · 4 written to · 2 wrote back · 1 signed up · 1 said no')
  })

  it('says nothing of a segment nothing was found for', () => {
    expect(segmentResultsWords(segmentResultsOf([]))).toBeNull()
  })
})
