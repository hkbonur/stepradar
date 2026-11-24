import { z } from 'zod'
import { refusal } from '../../lib/errors'
import { htmlText } from '../html'
import { dateOf, elementHolding, ldJsonOf, postText, type FetchPage } from './page'
import type { CommunityQuestion, CompetitorCommunityReader, ListedQuestion } from './types'

const SITE = 'Typeform Community'
const ORIGIN = 'https://community.typeform.com'

/** The most of a question the classifier reads. */
const QUESTION_TEXT_MAX = 6_000

const authorSchema = z.object({ name: z.string(), url: z.string().optional() })

/** A topic as its page describes it to search engines: a question (QAPage), or a discussion; the words come from the page itself. */
const topicSchema = z.union([
  z.object({
    '@type': z.literal('QAPage'),
    mainEntity: z.object({ name: z.string(), dateCreated: z.string(), author: authorSchema }),
  }),
  z.object({ '@type': z.literal('DiscussionForumPosting'), headline: z.string(), datePublished: z.string(), author: authorSchema }),
])

/**
 * The Typeform Community (community.typeform.com, Gainsight inSided): its
 * pages are rendered on the server, so a visitor without JavaScript reads
 * them. Its robots.txt asks visitors not to sort a list (`?sort=`), so only
 * the recent conversations as they open are read: the topics active last,
 * a few new ones a day among them. A topic's page names its asker with
 * their member page and holds their post in `qa-topic-post-content`; an
 * article or an idea is no one asking.
 */
export function typeformReader(fetchPage: FetchPage): CompetitorCommunityReader {
  return {
    name: 'typeform',
    pages: 1,
    async listing() {
      const url = `${ORIGIN}/activity/recent`
      const html = await fetchPage(url)
      const listed = html === null ? [] : listedIn(html)
      if (listed.length === 0) throw refusal(`${SITE} showed no topics at ${url}: its page may have changed.`)
      return listed
    },
    async question(listed) {
      const html = await fetchPage(listed.url)
      if (html === null) return null
      return questionOn(html, listed)
    },
  }
}

/** Each topic the page links to, once, in its order: a topic's address is its category and its slug, each ending in a number. */
function listedIn(html: string): ListedQuestion[] {
  const listed = new Map<string, ListedQuestion>()
  for (const [, url, externalId] of html.matchAll(/href="(https:\/\/community\.typeform\.com\/[a-z0-9-]+-\d+\/[a-z0-9-]+-(\d+))"/g)) {
    if (url !== undefined && externalId !== undefined && !listed.has(externalId)) listed.set(externalId, { externalId, url })
  }
  return [...listed.values()]
}

function questionOn(html: string, listed: ListedQuestion): CommunityQuestion | null {
  const blocks = ldJsonOf(html)
  const changed = () => refusal(`${SITE} showed nothing to read at ${listed.url}: its page may have changed.`)
  if (blocks.length === 0) throw changed()
  const topic = blocks.map((block) => topicSchema.safeParse(block)).find((parsed) => parsed.success)?.data
  if (topic === undefined) return null
  const post = elementHolding(html, 'qa-topic-post-content')
  if (post === null) throw changed()
  const said =
    topic['@type'] === 'QAPage'
      ? { title: topic.mainEntity.name, at: topic.mainEntity.dateCreated, author: topic.mainEntity.author }
      : { title: topic.headline, at: topic.datePublished, author: topic.author }
  const name = said.author.name.trim()
  return {
    externalId: listed.externalId,
    url: listed.url,
    title: htmlText(said.title),
    text: postText(post).slice(0, QUESTION_TEXT_MAX),
    author: { handle: name, name },
    profileUrl: said.author.url ?? null,
    postedAt: dateOf(said.at, SITE, listed.url),
  }
}
