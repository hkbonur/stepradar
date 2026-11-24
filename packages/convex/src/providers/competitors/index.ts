import { COMPETITOR_COMMUNITIES, type CompetitorSite } from '@stepradar/shared'
import { providersMode } from '../../lib/env'
import { jotformReader } from './jotform'
import { mockCompetitorReader } from './mock'
import { politeFetcher } from './page'
import type { CompetitorCommunityReader } from './types'
import { typeformReader } from './typeform'

/** The reader of a competitor community: the site's own in real mode, else the mock (ADR 0002). */
export function competitorReader(site: CompetitorSite): CompetitorCommunityReader {
  if (providersMode() === 'mock') return mockCompetitorReader(site)
  const fetchPage = politeFetcher(COMPETITOR_COMMUNITIES[site].name)
  switch (site) {
    case 'jotform_answers':
      return jotformReader(fetchPage)
    case 'typeform_community':
      return typeformReader(fetchPage)
  }
}

export type { CommunityQuestion, CompetitorCommunityReader, ListedQuestion } from './types'
