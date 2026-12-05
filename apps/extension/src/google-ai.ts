import { googleSearchUrl, type AiCitation, type AiOverviewRead, type ReadAiOverviewAsk } from '@stepradar/shared'
import type { AiOverviewPage } from './ai-overview-page'
import { resolveOnce, resultsPage, type GoogleTab } from './google'

/**
 * An AI answer pass's read of Google (ADR 0015, decision 3, and its
 * amendment of 2026-12-05), in the backlink pass's incognito window
 * (background.ts): each AI question's results page in turn, past a consent
 * page as a backlink search is, its AI Overview once Google has written it,
 * and each page it cites followed as far as its `/goto` link redirects. No
 * cited page is opened.
 */

/**
 * How long a results page with no AI Overview on it is read again before it
 * counts as none: on every read of 2026-12-05 one Google showed was on the
 * page from the start, hidden until written.
 */
export const NONE_WAIT_MS = 3_000

/** How long an AI Overview on the page may take to be written out before the pass fails; they took up to 4 s. */
export const WRITE_WAIT_MS = 20_000

const READ_EVERY_MS = 500

export async function readAiOverviews(
  ask: ReadAiOverviewAsk,
  tab: GoogleTab,
  pauses: { page: () => Promise<void>; link: () => Promise<void>; wait: (ms: number) => Promise<void> }
): Promise<{ questions: AiOverviewRead[] }> {
  // A page two questions cite, by the same link, is followed once.
  const followed = new Map<string, AiCitation['link']>()
  const questions: AiOverviewRead[] = []
  for (const [index, question] of ask.questions.entries()) {
    if (index > 0) await pauses.page()
    await tab.open(googleSearchUrl(question))
    await resultsPage(tab, question)
    const page = await writtenOverview(tab, question, pauses.wait)
    if (page.kind === 'none') {
      questions.push({ question, overview: null })
      continue
    }
    if (page.text === '') throw new Error(`Google’s AI Overview for "${question}" showed no text the extension could read.`)
    const citations: AiCitation[] = []
    for (const { title, href } of page.citations) {
      const link = followed.get(href) ?? (await resolveOnce(tab, href, pauses.link))
      followed.set(href, link)
      citations.push({ title: title || untitled(link), link })
    }
    questions.push({ question, overview: { text: page.text, citations } })
  }
  return { questions }
}

/** The AI Overview once written, or none once a while has passed with none on the page; one never finished fails the pass. */
async function writtenOverview(
  tab: GoogleTab,
  question: string,
  wait: (ms: number) => Promise<void>
): Promise<Exclude<AiOverviewPage, { kind: 'writing' }>> {
  for (let waited = 0; ; waited += READ_EVERY_MS) {
    const page = await tab.readOverview()
    if (page.kind === 'shown') return page
    if (page.kind === 'none' && waited >= NONE_WAIT_MS) return page
    if (waited >= WRITE_WAIT_MS)
      throw new Error(`Google’s AI Overview for "${question}" was not written out within ${WRITE_WAIT_MS / 1000} s.`)
    await wait(READ_EVERY_MS)
  }
}

/** What a citation the AI Overview showed no title for is called: the site it leads to. */
function untitled(link: AiCitation['link']): string {
  return link.kind === 'resolved' ? new URL(link.url).hostname : 'A page Google showed no title for'
}
