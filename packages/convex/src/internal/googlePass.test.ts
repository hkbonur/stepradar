import { describe, expect, it } from 'vitest'
import type { ReadPage } from '../providers/backlinks'
import { inOrderRead, readInBatches, type PageDecision, type PageForAsk } from './googlePass'

type Candidate = { url: string; domain: string }
type Fit = { page: PageForAsk<Candidate>; score: number }

const candidates: Candidate[] = ['a', 'b', 'c', 'd'].map((name) => ({ url: `https://${name}.example/`, domain: `${name}.example` }))
const readPage: ReadPage = async (url) => ({ kind: 'read', url, html: `<html><body>${url}</body></html>` })
const run = { readPage, asksBy: Date.now() + 10 * 60_000, pages: 20 }

/** A pass whose answer to a page is its place among the candidates, which is its score. */
function steps(asking: { now: number; most: number }) {
  return {
    unreadable: (candidate: Candidate) => `unreadable ${candidate.domain}`,
    ask: async (batch: PageForAsk<Candidate>[]) => {
      asking.now += 1
      asking.most = Math.max(asking.most, asking.now)
      await new Promise((resolve) => setTimeout(resolve, 5))
      asking.now -= 1
      return batch.map((page) => candidates.findIndex((candidate) => candidate.url === page.candidate.url))
    },
    decide: (page: PageForAsk<Candidate>, score: number): PageDecision<string, Fit> => ({ kind: 'fits', fit: { page, score } }),
    keep: async (fit: Fit) => ({ kind: 'kept' as const, read: `kept ${fit.page.candidate.domain}` }),
  }
}

describe('a pass’s pages read in rounds (ADR 0021, decision 8)', () => {
  it('asks one at a time and keeps in the order read, as a backlink pass does', async () => {
    const asking = { now: 0, most: 0 }
    const reads = await readInBatches(candidates, { ...run, perAsk: 1, atOnce: 1, kept: 2 }, { ...steps(asking), choose: inOrderRead<Fit> })
    expect(asking.most).toBe(1)
    expect(reads).toEqual(['kept a.example', 'kept b.example'])
  })

  it('asks a round’s readers at once, and keeps in the order the pass chooses, remembering what it judged out', async () => {
    const asking = { now: 0, most: 0 }
    const reads = await readInBatches(
      candidates,
      { ...run, perAsk: 1, atOnce: 4, kept: 2 },
      {
        ...steps(asking),
        choose: async (fits: Fit[]): Promise<PageDecision<string, Fit>[]> =>
          [...fits]
            .sort((a, b) => b.score - a.score)
            .map((fit) => (fit.score === 3 ? { kind: 'read', read: `judged out ${fit.page.candidate.domain}` } : { kind: 'fits', fit })),
      }
    )
    expect(asking.most).toBe(4)
    expect(reads).toEqual(['judged out d.example', 'kept c.example', 'kept b.example'])
  })

  it('keeps one page a domain, and fails the pass when one of its asks fails', async () => {
    const twice = [...candidates.slice(0, 1), { url: 'https://a.example/more', domain: 'a.example' }, ...candidates.slice(1, 2)]
    const kept = await readInBatches(
      twice,
      { ...run, perAsk: 1, atOnce: 3, kept: 3 },
      { ...steps({ now: 0, most: 0 }), choose: inOrderRead<Fit> }
    )
    expect(kept).toEqual(['kept a.example', 'kept b.example'])
    const failing = { ...steps({ now: 0, most: 0 }), choose: inOrderRead<Fit> }
    failing.ask = async (batch) => {
      if (batch[0]?.candidate.domain === 'b.example') throw new Error('declined')
      return batch.map(() => 0)
    }
    await expect(readInBatches(candidates, { ...run, perAsk: 1, atOnce: 4, kept: 2 }, failing)).rejects.toThrow('declined')
  })
})
