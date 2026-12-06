import { describe, expect, it } from 'vitest'
import { sameCommunity } from './communities'

describe('sameCommunity', () => {
  it('takes two spellings of a subreddit as one community, and two names as two', () => {
    expect(sameCommunity('LawFirm', 'lawfirm')).toBe(true)
    expect(sameCommunity('n8n', 'nocode')).toBe(false)
  })
})
