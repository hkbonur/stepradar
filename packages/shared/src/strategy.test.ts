import { describe, expect, it } from 'vitest'
import { allocatePillars, pillarWeights, shiftPillarWeights } from './strategy'

describe('pillarWeights', () => {
  const pillars = ['n8n tutorials', 'AI agents', 'Automation fails']

  it('gives equal shares when nothing is stored', () => {
    const weights = pillarWeights(pillars, undefined)
    expect(weights.map((entry) => entry.pillar)).toEqual(pillars)
    for (const entry of weights) expect(entry.weight).toBeCloseTo(1 / 3, 10)
    expect(pillarWeights(pillars, []).map((entry) => entry.weight)).toEqual(weights.map((entry) => entry.weight))
  })

  it('keeps stored weights, gives a new pillar the mean, drops a removed one, and normalizes', () => {
    const weights = pillarWeights(
      ['n8n tutorials', 'AI agents', 'Make'],
      [
        { pillar: 'n8n tutorials', weight: 0.5 },
        { pillar: 'AI agents', weight: 0.3 },
        { pillar: 'Automation fails', weight: 0.2 },
      ]
    )
    // Make gets the mean of 0.5 and 0.3; the three sum to 1.2 before normalizing.
    expect(weights.map((entry) => entry.pillar)).toEqual(['n8n tutorials', 'AI agents', 'Make'])
    expect(weights.map((entry) => entry.weight)).toEqual([0.5 / 1.2, 0.3 / 1.2, 0.4 / 1.2].map((weight) => expect.closeTo(weight, 10)))
  })

  it('has nothing to weigh without pillars', () => {
    expect(pillarWeights([], [{ pillar: 'gone', weight: 1 }])).toEqual([])
  })
})

describe('shiftPillarWeights', () => {
  const equal = pillarWeights(['a', 'b', 'c'], undefined)

  it('moves 0.1 from the worst pillar to the best once the best leads by 20%', () => {
    const shift = shiftPillarWeights(equal, [
      { pillar: 'a', score: 30, tiebreak: 0.01, posts: 3 },
      { pillar: 'b', score: 20, tiebreak: 0.01, posts: 2 },
      { pillar: 'c', score: 24, tiebreak: 0.01, posts: 4 },
    ])
    expect(shift?.change).toEqual({ up: 'a', down: 'b' })
    expect(shift?.weights.map((entry) => entry.weight)).toEqual(
      [1 / 3 + 0.1, 1 / 3 - 0.1, 1 / 3].map((weight) => expect.closeTo(weight, 10))
    )
  })

  it('changes nothing when the best leads by less than 20%', () => {
    const scores = [
      { pillar: 'a', score: 23.9, tiebreak: 0.05, posts: 3 },
      { pillar: 'b', score: 20, tiebreak: 0.01, posts: 3 },
    ]
    expect(shiftPillarWeights(equal, scores)).toBeNull()
  })

  it('breaks a tie on value with clicks per view, by the same 20%', () => {
    const tie = (tiebreak: number) => [
      { pillar: 'a', score: 0, tiebreak: 0.01, posts: 3 },
      { pillar: 'b', score: 0, tiebreak, posts: 3 },
    ]
    expect(shiftPillarWeights(equal, tie(0.012))?.change).toEqual({ up: 'b', down: 'a' })
    expect(shiftPillarWeights(equal, tie(0.0119))).toBeNull()
  })

  it('counts only pillars with two measured posts, and needs two of them', () => {
    expect(
      shiftPillarWeights(equal, [
        { pillar: 'a', score: 50, tiebreak: 0, posts: 1 },
        { pillar: 'b', score: 10, tiebreak: 0, posts: 2 },
      ])
    ).toBeNull()
    expect(shiftPillarWeights(equal, [])).toBeNull()
  })

  it('never takes a pillar under the floor', () => {
    const lopsided = [
      { pillar: 'a', weight: 0.75 },
      { pillar: 'b', weight: 0.15 },
      { pillar: 'c', weight: 0.1 },
    ]
    const scores = [
      { pillar: 'a', score: 30, tiebreak: 0, posts: 3 },
      { pillar: 'b', score: 20, tiebreak: 0, posts: 3 },
      { pillar: 'c', score: 10, tiebreak: 0, posts: 3 },
    ]
    expect(shiftPillarWeights(lopsided, scores)).toBeNull()
    const partial = shiftPillarWeights(lopsided, scores.slice(0, 2))
    expect(partial?.weights.map((entry) => entry.weight)).toEqual([0.8, 0.1, 0.1].map((weight) => expect.closeTo(weight, 10)))
  })

  it('ignores a score for a pillar without a weight', () => {
    const scores = [
      { pillar: 'gone', score: 90, tiebreak: 0, posts: 5 },
      { pillar: 'a', score: 10, tiebreak: 0, posts: 3 },
    ]
    expect(shiftPillarWeights(equal, scores)).toBeNull()
  })
})

describe('allocatePillars', () => {
  it('shares slots by weight, ties to the pillar listed first', () => {
    const weights = pillarWeights(['a', 'b', 'c'], undefined)
    expect(allocatePillars(weights, {}, 3)).toEqual(['a', 'b', 'c'])
    expect(allocatePillars(weights, {}, 0)).toEqual([])
  })

  it('tops up the pillars the recent weeks gave less than their weight', () => {
    const weights = pillarWeights(['a', 'b', 'c'], undefined)
    expect(allocatePillars(weights, { a: 4, b: 4, c: 1 }, 3)).toEqual(['c', 'c', 'c'])
  })

  it('follows the weights over a month of slots', () => {
    const weights = [
      { pillar: 'a', weight: 0.5 },
      { pillar: 'b', weight: 0.3 },
      { pillar: 'c', weight: 0.2 },
    ]
    const picks = allocatePillars(weights, {}, 20)
    expect(picks.filter((pillar) => pillar === 'a')).toHaveLength(10)
    expect(picks.filter((pillar) => pillar === 'b')).toHaveLength(6)
    expect(picks.filter((pillar) => pillar === 'c')).toHaveLength(4)
  })

  it('ignores prior posts of a pillar the account no longer has', () => {
    const weights = pillarWeights(['a', 'b'], undefined)
    expect(allocatePillars(weights, { gone: 10, a: 1 }, 1)).toEqual(['b'])
  })
})
