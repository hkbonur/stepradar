import { COMPETITOR_COMMUNITIES, type CompetitorSite } from '@stepradar/shared'
import type { CommunityQuestion, CompetitorCommunityReader } from './types'

/** How long one set of the mock's questions is new: a pass every few hours meets a new set. */
const WINDOW_MS = 4 * 3_600_000

/** What the mock's askers ask: one stuck on a limit the sponsor's kind of product lifts, two not. */
const ASKS = [
  {
    title: 'Can a form send its answers back into my workflow?',
    text: (competitor: string) =>
      `We send ${competitor} forms to clients from our automation, but ${competitor} cannot send the answers back into the same run, so we poll a sheet as a workaround. Is there a better way?`,
  },
  {
    title: 'How do I change the colour of the submit button?',
    text: () => 'I want the submit button to match our brand colour. Where is that setting?',
  },
  {
    title: 'I was charged twice this month',
    text: () => 'My card shows two charges for the same plan. Who do I contact for a refund?',
  },
]

/**
 * A competitor community with fixed questions, three a window, so the tests
 * and the demo meet the same ones. A question's id names its window, so a
 * later window lists new questions.
 */
export function mockCompetitorReader(site: CompetitorSite): CompetitorCommunityReader {
  const { url, competitor } = COMPETITOR_COMMUNITIES[site]
  const window = () => Math.floor(Date.now() / WINDOW_MS)
  const questionOf = (externalId: string): CommunityQuestion | null => {
    const [, at, index] = /^mock-(\d+)-(\d+)$/.exec(externalId) ?? []
    const ask = ASKS[Number(index)]
    if (at === undefined || ask === undefined) return null
    return {
      externalId,
      url: `${url}${externalId}`,
      title: ask.title,
      text: ask.text(competitor),
      author: { handle: `asker_${index}`, name: `asker_${index}` },
      profileUrl: null,
      postedAt: Number(at) * WINDOW_MS,
    }
  }
  return {
    name: 'mock',
    pages: 1,
    async listing() {
      const at = window()
      return ASKS.map((_, index) => ({ externalId: `mock-${at}-${index}`, url: `${url}mock-${at}-${index}` }))
    },
    async question(listed) {
      return questionOf(listed.externalId)
    },
  }
}
