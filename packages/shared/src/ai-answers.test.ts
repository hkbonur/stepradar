import { describe, expect, it } from 'vitest'
import { aiAnswerNames, aiAnswerWords } from './ai-answers'

describe('how an AI answer is said', () => {
  it('says whether it names the sponsor in a row’s few words, and who else it names where it is open', () => {
    const leaves = { kind: 'shown', namesSponsor: false, competitorsNamed: ['Tally', 'Jotform', 'Fillout'] } as const
    expect(aiAnswerNames(leaves, 'Formstep')).toBe('Leaves Formstep out')
    expect(aiAnswerWords(leaves, 'Formstep')).toBe('Leaves Formstep out; names Tally, Jotform and Fillout')
    expect(aiAnswerWords({ ...leaves, competitorsNamed: ['Tally'] }, 'Formstep')).toBe('Leaves Formstep out; names Tally')
    expect(aiAnswerWords({ ...leaves, competitorsNamed: [] }, 'Formstep')).toBe('Leaves Formstep out')
  })

  it('says an answer that names the sponsor the same in both, and no AI Overview as such', () => {
    const names = { kind: 'shown', namesSponsor: true, competitorsNamed: ['Tally'] } as const
    expect(aiAnswerNames(names, 'Formstep')).toBe('Names Formstep')
    expect(aiAnswerWords(names, 'Formstep')).toBe('Names Formstep')
    expect(aiAnswerNames({ kind: 'none' }, 'Formstep')).toBe('Google showed no AI Overview')
    expect(aiAnswerWords({ kind: 'none' }, 'Formstep')).toBe('Google showed no AI Overview')
  })
})
