import { providersMode } from '../../lib/env'
import { mockRankDomain, mockReadPage } from './mock'
import { politePages, type ReadPage } from './pages'
import { trancoRanks, type RankDomain } from './tranco'

/** What a backlink pass reads besides Google: the pages, politely, and each domain's traffic rank on Tranco; the mocks in mock mode (ADR 0002). */
export function backlinkReaders(): { readPage: ReadPage; rankDomain: RankDomain } {
  if (providersMode() === 'mock') return { readPage: mockReadPage, rankDomain: mockRankDomain }
  return { readPage: politePages(), rankDomain: trancoRanks() }
}

export type { PageRead, ReadPage } from './pages'
export type { RankDomain } from './tranco'
