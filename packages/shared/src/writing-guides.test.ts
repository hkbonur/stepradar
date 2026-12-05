import { describe, expect, it } from 'vitest'
import { DEFAULT_WRITING_GUIDES, WRITING_GUIDE_KINDS, WRITING_GUIDE_MAX, writingGuideFor, writingGuideProblem } from './writing-guides'

describe('a writing guide (ADR 0016)', () => {
  it('reads the operator’s own guide where they wrote one, and Stepradar’s otherwise', () => {
    expect(writingGuideFor(undefined, 'reply')).toBe(DEFAULT_WRITING_GUIDES.reply)
    expect(writingGuideFor({ reply: 'Be brief.' }, 'reply')).toBe('Be brief.')
    expect(writingGuideFor({ reply: 'Be brief.' }, 'site_answer')).toBe(DEFAULT_WRITING_GUIDES.site_answer)
  })

  it('keeps a guide with words in it, within the limit', () => {
    expect(writingGuideProblem('Be brief.')).toBeNull()
    expect(writingGuideProblem('  ')).toBe('Write the guide, or go back to Stepradar’s.')
    expect(writingGuideProblem('x'.repeat(WRITING_GUIDE_MAX + 1))).toBe('Keep a guide to 10,000 characters; this one is 10,001.')
  })

  it('ships one guide of each kind, sponsor-free and within the limit', () => {
    for (const kind of WRITING_GUIDE_KINDS) {
      expect(writingGuideProblem(DEFAULT_WRITING_GUIDES[kind])).toBeNull()
      expect(DEFAULT_WRITING_GUIDES[kind]).not.toMatch(/formstep/i)
    }
  })
})
