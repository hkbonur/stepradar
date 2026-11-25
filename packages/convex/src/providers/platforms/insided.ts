import { discourseItemId, discourseItemOf, forumHost, type DiscussionPost, type Forum } from '@stepradar/shared'
import { z } from 'zod'
import { refusal } from '../../lib/errors'
import { politeFetcher, postText, type FetchPage } from '../competitors/page'
import { cutShort } from '../html'
import { rankFound } from './found'
import type { FoundThread, PlatformReader, SearchQuery } from './types'

/**
 * A forum on Gainsight inSided (the Zapier Community), read as a visitor
 * without JavaScript reads it: its pages are rendered on the server, and each
 * carries what it shows as JSON in the `data-props` of its widgets. No key,
 * no sign-in, a page every three seconds under Stepradar's own name
 * (competitors/page.ts `politeFetcher`), and only pages its robots.txt lets
 * every visitor read: community.zapier.com asks visitors not to search
 * (`search?q=`), sort (`sort=`), open a post by id (`postid=`) or read a
 * member's page (`/members/`), so the reader never searches by words and
 * never reads the account's own posts (no match, no comments: the operator
 * gives the link to what they posted).
 */

/** The widget that lists a forum's recently active topics, and the one that shows a topic with its replies. */
const LISTING_WIDGET = 'destination/modules/Content/activity/activity-topics-list'
const TOPIC_WIDGET = 'destination/modules/Content/TopicView/V2/index.sync'

/** The recently active topics, as they open: the forum's own next page link sorts (`sort=`), which robots.txt asks visitors not to. */
const LISTING_PATH = '/activity/recent'

/** How many pages of recent activity a sweep reads at most, 25 topics a page, newest activity first. */
const LISTING_PAGES = 4

/** What someone asks or starts a discussion with; an article, an idea or a poll is the forum's, or no one asking. */
const ASKING = new Set(['question', 'conversation'])

/** The most of a found topic's first post the classifier and the writer read, and of each post of a discussion. */
const THREAD_TEXT_MAX = 6000
const DISCUSSION_POSTS = 12
const DISCUSSION_TEXT_MAX = 1500

/** A page's link to the community's guidelines, by the words its address says them with. */
const GUIDELINES_LINK = /^[a-z0-9-]+-\d+\/[a-z0-9-]*(?:code-of-conduct|guidelines|community-rules)[a-z0-9-]*-\d+$/

const listedTopicSchema = z.object({
  publicId: z.string(),
  title: z.string(),
  content: z.string(),
  categoryName: z.string(),
  contentType: z.string(),
  likes: z.number(),
  publishedAt: z.string(),
  lastActivityAt: z.string(),
  author: z.object({ username: z.string() }),
  sticky: z.boolean(),
  hasBestAnswer: z.boolean(),
  topicUrl: z.object({ destination: z.string() }),
})

const listingSchema = z.object({
  topics: z.array(listedTopicSchema),
  pagination: z.object({ currentPage: z.number(), pageSize: z.number(), total: z.number() }),
})
type Listing = z.infer<typeof listingSchema>

const topicViewSchema = z.object({
  authors: z.record(z.string(), z.object({ name: z.string() })),
  topic: z.object({ publicId: z.string(), content: z.string(), authorId: z.string(), closed: z.boolean() }),
  repliesProps: z.object({
    replies: z.array(z.object({ publicReplyId: z.string(), content: z.string(), authorId: z.string(), isBestAnswer: z.boolean() })),
  }),
})
type TopicView = z.infer<typeof topicViewSchema>

/**
 * The forum at an https origin when inSided runs it: its recently active
 * topics' page carries the listing widget, read by its JSON, and the site's
 * name is what its titles end in ("… | Zapier Community"). Null for any
 * other site, or one that cannot be read.
 */
export async function insidedForumAt(origin: string, fetchPage: FetchPage = politeFetcher(forumHost({ origin }))): Promise<Forum | null> {
  let html: string | null
  try {
    html = await fetchPage(`${origin}${LISTING_PATH}`)
  } catch {
    return null
  }
  if (html === null || listingOn(html) === null) return null
  const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]
  const name = attributeText(title?.split(' | ').at(-1) ?? '').trim()
  return { origin, name: name === '' ? forumHost({ origin }) : name, software: 'insided' }
}

/**
 * An inSided forum's reader: the listener's new topics, a community's rules
 * (the forum's guidelines, where a page links to them) and the discussion a
 * reply joins. The robots.txt and each listing page are read once per
 * reader, which lives for one job, and its pages one at a time.
 */
export function insidedReader(forum: Forum, fetchPage: FetchPage = politeFetcher(forum.name)): PlatformReader {
  const inTurn = oneAtATime(fetchPage)
  let robotsRead: Promise<(path: string) => boolean> | undefined
  const allowed = () => (robotsRead ??= inTurn(`${forum.origin}/robots.txt`).then((text) => robotsAllow(text ?? '')))
  const page = async (path: string): Promise<string | null> => {
    if (!(await allowed())(path)) throw refusal(`${forum.name} asks visitors not to read ${path}, so Stepradar does not.`)
    return inTurn(`${forum.origin}${path}`)
  }
  const listings = new Map<number, Promise<{ html: string; listing: Listing }>>()
  const listingPage = (number: number) => {
    const known = listings.get(number)
    if (known) return known
    const read = page(number === 1 ? LISTING_PATH : `${LISTING_PATH}?page=${number}`).then((html) => {
      const listing = html === null ? null : listingOn(html)
      if (html === null || listing === null) throw refusal(`${forum.name} showed no topics at ${LISTING_PATH}: its page may have changed.`)
      return { html, listing }
    })
    listings.set(number, read)
    return read
  }
  let guidelinesRead: Promise<string> | undefined
  const guidelines = () =>
    (guidelinesRead ??= listingPage(1).then(async ({ html }) => {
      const link = guidelinesLinkOn(html, forum)
      const view = link === null ? null : await topicAt(page, link)
      if (view === null) return `${forum.name} links a visitor to no community guidelines, so none were read.`
      return postText(view.topic.content)
    }))

  return {
    platform: 'forum',
    name: 'insided',

    /**
     * The topics started since the query's time, newest first, from the
     * recently active topics: someone asking, not an article or a pinned
     * note, and not settled by a best answer. A search by words is no page
     * robots.txt lets a visitor read, so a query for the profile's names
     * (`named`) finds nothing here; the classifier reads every new topic.
     */
    async search(query: SearchQuery): Promise<FoundThread[]> {
      if (query.named) return []
      const kept = query.communities === null ? null : new Set(query.communities.map((name) => name.toLowerCase()))
      const found: FoundThread[] = []
      for (let number = 1; number <= LISTING_PAGES; number += 1) {
        const { listing } = await listingPage(number)
        for (const topic of listing.topics) {
          const postedAt = Date.parse(topic.publishedAt)
          if (!ASKING.has(topic.contentType) || topic.sticky || topic.hasBestAnswer || !(postedAt >= query.since)) continue
          if (kept !== null && !kept.has(topic.categoryName.toLowerCase())) continue
          if (query.known?.has(topic.publicId) === true) continue
          found.push({
            externalId: topic.publicId,
            url: topic.topicUrl.destination,
            title: topic.title,
            text: cutShort(postText(topic.content), THREAD_TEXT_MAX),
            postedAt,
            author: { handle: topic.author.username, name: topic.author.username },
            reach: topic.likes,
            community: topic.categoryName,
            topics: [],
          })
        }
        // Topics are listed by their last activity, so a page that ends before the query's time ends the read.
        const last = listing.topics.at(-1)
        const { currentPage, pageSize, total } = listing.pagination
        if (last === undefined || Date.parse(last.lastActivityAt) < query.since || currentPage * pageSize >= total) break
      }
      return rankFound(found, query)
    },

    rules: () => guidelines(),

    /**
     * The other posts of the item's topic, the replies its first page shows
     * oldest first, and the topic's own post when the item is a reply; the
     * best answer is marked accepted. Null when the forum no longer shows
     * the topic.
     */
    async discussion(externalId: string): Promise<DiscussionPost[] | null> {
      const item = discourseItemOf(externalId)
      if (item === null) return []
      const view = await topicAt(page, `/topic/show?tid=${item.topicId}`)
      if (view === null) return null
      const nameOf = (authorId: string) => view.authors[authorId]?.name ?? 'someone'
      const opening = {
        id: discourseItemId(item.topicId, 1),
        author: nameOf(view.topic.authorId),
        content: view.topic.content,
        accepted: false,
      }
      const replies = view.repliesProps.replies.map((reply) => ({
        id: discourseItemId(item.topicId, Number(reply.publicReplyId)),
        author: nameOf(reply.authorId),
        content: reply.content,
        accepted: reply.isBestAnswer,
      }))
      return [opening, ...replies]
        .filter((post) => post.id !== externalId)
        .slice(0, DISCUSSION_POSTS)
        .map((post) => ({ author: post.author, text: cutShort(postText(post.content), DISCUSSION_TEXT_MAX), accepted: post.accepted }))
    },
  }
}

/** A topic's page read by its widget's JSON; null when the forum has no such topic. */
async function topicAt(page: (path: string) => Promise<string | null>, path: string): Promise<TopicView | null> {
  const html = await page(path)
  if (html === null) return null
  const props = propsOf(html, TOPIC_WIDGET)
  if (props === null) throw refusal(`A topic at ${path} showed nothing to read: its page may have changed.`)
  return topicViewSchema.parse(props)
}

/** The topics a recently active topics' page lists; null when the page carries no listing. */
function listingOn(html: string): Listing | null {
  const props = propsOf(html, LISTING_WIDGET)
  const listing = props === null ? null : listingSchema.safeParse(props)
  return listing?.success ? listing.data : null
}

/** The path of the topic a page links to as the community's guidelines; null when it links to none. */
function guidelinesLinkOn(html: string, forum: Forum): string | null {
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
    if (href === undefined || !href.startsWith(`${forum.origin}/`)) continue
    const path = href.slice(forum.origin.length + 1)
    if (GUIDELINES_LINK.test(path)) return `/${path}`
  }
  return null
}

/** The JSON a widget of the page carries in its `data-props`, decoded; null when the page has no such widget or it does not parse. */
function propsOf(html: string, widget: string): unknown {
  const escaped = widget.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  const value = new RegExp(`data-preact="${escaped}"[^>]*?data-props="([^"]*)"`).exec(html)?.[1]
  if (value === undefined) return null
  try {
    return JSON.parse(attributeText(value))
  } catch {
    return null
  }
}

const ATTRIBUTE_ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'" }

/** An attribute's value as written in the page, its entities decoded once: what the page's script reads. */
function attributeText(value: string): string {
  return value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(quot|amp|lt|gt|apos));/gi, (entity, decimal?: string, hex?: string, named?: string) => {
    if (named !== undefined) return ATTRIBUTE_ENTITIES[named.toLowerCase()] ?? entity
    const point = decimal === undefined ? Number.parseInt(hex ?? '', 16) : Number(decimal)
    return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity
  })
}

/**
 * Whether robots.txt lets every visitor (`User-agent: *`) read a path with
 * its query: a rule that starts with "/" disallows the paths it begins, `*`
 * standing for anything and `$` for the end; any other rule (`sort=`,
 * `search?q=`) disallows a path that holds it anywhere, the stricter of its
 * readings.
 */
export function robotsAllow(robots: string): (path: string) => boolean {
  const rules: string[] = []
  let forEveryone = false
  let inAgents = false
  for (const raw of robots.split('\n')) {
    const line = raw.replace(/#.*/, '').trim()
    const field = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line)
    if (!field?.[1]) continue
    const [name, value = ''] = [field[1].toLowerCase(), field[2]?.trim()]
    if (name === 'user-agent') {
      // Several agents in a row share the rules that follow them.
      if (!inAgents) forEveryone = false
      inAgents = true
      if (value === '*') forEveryone = true
      continue
    }
    inAgents = false
    if (name === 'disallow' && forEveryone && value !== '') rules.push(value)
  }
  const matchers = rules.map((rule) => {
    if (!rule.startsWith('/')) return (path: string) => path.includes(rule)
    const end = rule.endsWith('$')
    const body = (end ? rule.slice(0, -1) : rule).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')
    const anchored = new RegExp(`^${body}${end ? '$' : ''}`)
    return (path: string) => anchored.test(path)
  })
  return (path) => !matchers.some((disallows) => disallows(path))
}

/** Pages fetched one after another, so two reads of one job never ask the forum at once. */
function oneAtATime(fetchPage: FetchPage): FetchPage {
  let last: Promise<unknown> = Promise.resolve()
  return (url) => {
    const next = last.then(() => fetchPage(url))
    last = next.catch(() => undefined)
    return next
  }
}
