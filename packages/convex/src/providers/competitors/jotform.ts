import { z } from 'zod'
import { refusal } from '../../lib/errors'
import { htmlText } from '../html'
import { dateOf, elementHolding, ldJsonOf, postText, type FetchPage } from './page'
import type { CommunityQuestion, CompetitorCommunityReader, ListedQuestion } from './types'

const SITE = 'Jotform answers'
const ORIGIN = 'https://www.jotform.com'

/** The most of a question the classifier reads: a pasted form or log can run long. */
const QUESTION_TEXT_MAX = 6_000

/** A question as its page describes it to search engines; the words are read from the page itself, which keeps their paragraphs. */
const postingSchema = z.object({
  '@type': z.literal('DiscussionForumPosting'),
  headline: z.string(),
  author: z.object({ name: z.string() }),
  datePublished: z.string(),
})

/**
 * Jotform's public answers (www.jotform.com/answers): server-rendered pages
 * anyone can read. The listing shows ten questions a page, the ones answered
 * or asked last first, and its robots.txt lets any visitor read it and each
 * question. A question's page names its asker (no public profile) and when
 * they asked, and holds their post in `#thread-post`, the support team's
 * answers apart from it.
 */
export function jotformReader(fetchPage: FetchPage): CompetitorCommunityReader {
  return {
    name: 'jotform',
    pages: 3,
    async listing(page) {
      const url = page === 1 ? `${ORIGIN}/answers/` : `${ORIGIN}/answers/?page=${page}`
      const html = await fetchPage(url)
      const list = html === null ? null : elementHolding(html, 'aria-label="Recent Questions"', 'ul')
      const listed = list === null ? [] : listedIn(list)
      if (listed.length === 0) throw refusal(`${SITE} showed no list of questions at ${url}: its page may have changed.`)
      return listed
    },
    async question(listed) {
      const html = await fetchPage(listed.url)
      if (html === null) return null
      return questionOn(html, listed)
    },
  }
}

/** Each question a listing links to, once, in its order. */
function listedIn(list: string): ListedQuestion[] {
  const listed = new Map<string, ListedQuestion>()
  for (const [, url, externalId] of list.matchAll(/href="(https:\/\/www\.jotform\.com\/answers\/(\d+)-[^"#?]*)"/g)) {
    if (url !== undefined && externalId !== undefined && !listed.has(externalId)) listed.set(externalId, { externalId, url })
  }
  return [...listed.values()]
}

function questionOn(html: string, listed: ListedQuestion): CommunityQuestion {
  const posting = ldJsonOf(html)
    .map((block) => postingSchema.safeParse(block))
    .find((parsed) => parsed.success)?.data
  const post = elementHolding(html, 'id="thread-post"')
  if (posting === undefined || post === null) throw refusal(`${SITE} showed no question at ${listed.url}: its page may have changed.`)
  const name = posting.author.name.trim()
  return {
    externalId: listed.externalId,
    url: listed.url,
    title: htmlText(posting.headline),
    text: postText(post).slice(0, QUESTION_TEXT_MAX),
    author: { handle: name, name },
    profileUrl: null,
    postedAt: dateOf(posting.datePublished, SITE, listed.url),
  }
}
