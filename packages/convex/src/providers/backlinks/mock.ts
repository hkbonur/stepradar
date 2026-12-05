import type { GoogleResult, RequestAnswer, TrafficRank } from '@stepradar/shared'
import type { ReadPage } from './pages'
import type { RankDomain } from './tranco'

/**
 * Backlinks' readers in mock mode (ADR 0002): each page a list of tools
 * with a contact address and a contact page, and each domain a rank from
 * its name, the same every time.
 */

export const mockReadPage: ReadPage = async (url) => {
  const { origin, pathname } = new URL(url)
  // A page that is gone by the time a message is drafted (tests of internal/backlinkMessage.ts).
  if (pathname.startsWith('/gone')) return { kind: 'unreadable', why: 'it answered 404' }
  if (pathname.startsWith('/contact'))
    return {
      kind: 'read',
      url,
      html: `<html><body><h1>Contact</h1><a href="mailto:editor@${new URL(url).hostname}">Email the editor</a></body></html>`,
    }
  return {
    kind: 'read',
    url,
    html: `<html><head><title>The best tools for small teams</title></head><body><h1>The best tools for small teams</h1><p>We tested the tools teams use to collect what they need from clients.</p><ol><li>Typeform</li><li>Jotform</li></ol><a href="${origin}/contact">Contact us</a></body></html>`,
  }
}

export const mockRankDomain: RankDomain = async (domain): Promise<TrafficRank> => {
  const hash = [...domain].reduce((sum, character) => (sum * 31 + character.charCodeAt(0)) % 1_000_003, 7)
  return hash % 3 === 0 ? { kind: 'outside' } : { kind: 'ranked', rank: 1_000 + (hash % 900_000) }
}

/**
 * The extension's search of Google in mock mode: three results a search,
 * each on a site of its own, followed to its address, and for the first
 * search a Reddit thread fourth (a ranked thread, ADR 0018).
 */
export function mockGoogleAnswer(queries: readonly string[]): Extract<RequestAnswer, { kind: 'search_google' }> {
  return {
    kind: 'search_google',
    searches: queries.map((query, index) => ({
      query,
      results: [...sites(query, index), ...(index === 0 ? [redditThread(query)] : [])],
    })),
  }
}

function redditThread(query: string): GoogleResult {
  return {
    position: 4,
    title: `What do you use for ${query}?`,
    host: 'www.reddit.com',
    breadcrumb: 'r/Accounting',
    snippet: `Looking for ${query}. What do you all use?`,
    dateShown: null,
    link: { kind: 'resolved', url: 'https://www.reddit.com/r/Accounting/comments/mockrank1/what_do_you_use/' },
  }
}

function sites(query: string, index: number): GoogleResult[] {
  return [1, 2, 3].map((position) => {
    const host = `tools-${index + 1}-${position}.example`
    return {
      position,
      title: `The best tools for ${query}`,
      host,
      breadcrumb: 'Guides',
      snippet: `We compared the tools people use for ${query}.`,
      dateShown: null,
      link: { kind: 'resolved', url: `https://${host}/best-tools` },
    }
  })
}
