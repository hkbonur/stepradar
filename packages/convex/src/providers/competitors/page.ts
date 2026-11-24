import { refusal } from '../../lib/errors'
import { htmlText } from '../html'

/** Who reads, as the sites see it: the tool, never a person. */
export const READER_USER_AGENT = 'Stepradar/1 (a local tool that reads public pages, signed in nowhere)'

/** How long a reader waits between two pages of one site, so a pass reads like a person clicking through. */
export const PAGE_GAP_MS = 3_000

/** How long a site has to answer one page. */
const TIMEOUT_MS = 15_000

/** A page's HTML by its address; null when the site says it is gone. */
export type FetchPage = (url: string) => Promise<string | null>

/**
 * Pages of one site fetched one after another, at least `gapMs` apart, as a
 * visitor without JavaScript fetches them, under Stepradar's own name. A page
 * gone (404, 410) is null; any other error, or no answer, is a refusal the
 * inbox shows, since the operator reads it.
 */
export function politeFetcher(site: string, gapMs = PAGE_GAP_MS): FetchPage {
  let lastAt: number | null = null
  return async (url) => {
    if (lastAt !== null) {
      const wait = lastAt + gapMs - Date.now()
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    }
    let response: Response
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': READER_USER_AGENT, Accept: 'text/html' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (caught) {
      throw refusal(
        `${site} could not be reached: ${caught instanceof Error ? caught.message : String(caught)}. The next pass tries again.`
      )
    } finally {
      lastAt = Date.now()
    }
    if (response.status === 404 || response.status === 410) return null
    if (!response.ok) throw refusal(`${site} could not be read: it answered ${response.status}. The next pass tries again.`)
    return response.text()
  }
}

/** Every `application/ld+json` block of a page that parses; a page may carry several. */
export function ldJsonOf(html: string): unknown[] {
  const blocks: unknown[] = []
  for (const [, json] of html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      blocks.push(JSON.parse(json ?? ''))
    } catch {
      // A block that does not parse says nothing; the reader refuses a page whose question it cannot find.
    }
  }
  return blocks
}

/**
 * The inner HTML of the `<tag>` element whose opening tag holds `marker`,
 * counted to its own closing tag across the elements nested in it; null when
 * the page holds no such element.
 */
export function elementHolding(html: string, marker: string, tag = 'div'): string | null {
  const at = html.indexOf(marker)
  if (at === -1) return null
  const start = html.lastIndexOf(`<${tag}`, at)
  if (start === -1) return null
  const open = html.indexOf('>', at)
  let depth = 0
  for (const match of html.slice(start).matchAll(new RegExp(`<${tag}\\b|</${tag}>`, 'gi'))) {
    depth += match[0].startsWith('</') ? -1 : 1
    if (depth === 0) return html.slice(open + 1, start + (match.index ?? 0))
  }
  return null
}

/** The instant a page dates a question at; a date it does not write as one means the page changed, which the reader refuses. */
export function dateOf(written: string, site: string, url: string): number {
  const at = Date.parse(written)
  if (Number.isNaN(at))
    throw refusal(`${site} dated the question at ${url} "${written}", which Stepradar cannot read: its page may have changed.`)
  return at
}

/**
 * A post's HTML as the text its reader sees: white space runs as one space,
 * as a browser renders it outside `<pre>`, so the page's own indentation
 * never reaches the words; paragraphs, breaks and list items end lines.
 */
export function postText(html: string): string {
  return htmlText(html.replace(/\s+/g, ' ')).replace(/\n +/g, '\n')
}
