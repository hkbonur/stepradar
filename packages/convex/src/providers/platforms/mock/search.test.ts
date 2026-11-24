import { describe, expect, it } from 'vitest'
import { mockSearch } from './search'

describe('mock search', () => {
  it('keeps the fixed automation stories for an account they touch', async () => {
    const found = await mockSearch('reddit')({
      terms: ['n8n tutorials'],
      since: 0,
      limit: 5,
      communities: null,
      sponsorName: 'Formstep',
      niche: 'n8n',
    })
    expect(found[0]?.title).toBe('n8n webhook fails silently when the client sends a form, how do I debug?')
  })

  it('tells an account in another niche stories about its own terms', async () => {
    const found = await mockSearch('forum')({
      terms: ['Figma how-tos', 'design systems'],
      since: 0,
      limit: 5,
      communities: null,
      sponsorName: 'Formstep',
      niche: 'n8n',
    })
    expect(found.map((signal) => signal.title)).toEqual([
      'Best way to handle figma how-tos for a client project?',
      'design systems: it works locally but not in production',
    ])
  })
})
