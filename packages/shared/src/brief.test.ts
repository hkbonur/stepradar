import { describe, expect, it } from 'vitest'
import { ASK_IN_FLIGHT_MS, askInFlight, briefStale, verdictLabel } from './brief'

describe('a brief', () => {
  it('is stale once the editor holds another draft than the one it read, spaces aside', () => {
    const brief = { draft: 'Use a Wait node.\n\nThen a webhook.' }
    expect(briefStale(brief, '  Use a Wait node. Then a webhook. ')).toBe(false)
    expect(briefStale(brief, 'Use a Form node.')).toBe(true)
  })

  it('names the sponsor where its call says to leave it out', () => {
    expect(verdictLabel('post_unnamed', 'Formstep')).toBe('Post it without naming Formstep')
    expect(verdictLabel('ask_first', 'Formstep')).toBe('Ask a question first')
  })

  it('counts an ask as in flight for as long as the action that asked can run', () => {
    expect(askInFlight(0, ASK_IN_FLIGHT_MS - 1)).toBe(true)
    expect(askInFlight(0, ASK_IN_FLIGHT_MS)).toBe(false)
  })
})
