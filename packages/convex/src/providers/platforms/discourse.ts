import {
  discourseItemId,
  discourseItemOf,
  forumHost,
  type AccountReach,
  type DiscussionPost,
  type Forum,
  type ImportedPost,
  type ItemCounts,
} from '@stepradar/shared'
import { z } from 'zod'
import { refusal } from '../../lib/errors'
import { htmlText } from '../html'
import { rankFound } from './found'
import type {
  ActivityQuery,
  CommentsQuery,
  CountedItem,
  CountsQuery,
  FoundThread,
  PlatformComment,
  PlatformReader,
  SearchQuery,
} from './types'

/** What any Discourse forum says of itself to a visitor: its title, and whether it asks visitors to sign in. */
const basicInfoSchema = z.object({ title: z.string(), login_required: z.boolean() })

/**
 * The forum at an https origin, as the setup finds it: a Discourse forum
 * answers `/site/basic-info.json` with its title, and one anyone can read is
 * read by the Discourse reader; any other site is other software, run by
 * hand, and named by its host. A private Discourse forum is refused: the
 * reader reads only what anyone can.
 */
export async function discourseForumAt(origin: string): Promise<Forum> {
  const host = forumHost({ origin })
  let response: Response
  try {
    response = await fetch(`${origin}/site/basic-info.json`, { headers: { Accept: 'application/json' } })
  } catch (error) {
    throw refusal(`Stepradar could not reach ${host}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const info = response.ok ? basicInfoSchema.safeParse(await response.json().catch(() => null)) : null
  if (!info?.success) return { origin, name: host, software: 'other' }
  if (info.data.login_required)
    throw refusal(`${info.data.title} asks visitors to sign in, and Stepradar reads only forums anyone can read.`)
  return { origin, name: info.data.title, software: 'discourse' }
}

const searchSchema = z.object({
  posts: z
    .array(
      z.object({
        id: z.number(),
        username: z.string(),
        name: z.string().nullish(),
        created_at: z.string(),
        like_count: z.number(),
        blurb: z.string(),
        post_number: z.number(),
        topic_id: z.number(),
      })
    )
    .default([]),
  topics: z
    .array(
      z.object({
        id: z.number(),
        title: z.string(),
        slug: z.string(),
        posts_count: z.number(),
        category_id: z.number().nullish(),
        closed: z.boolean().optional(),
        archived: z.boolean().optional(),
        // Only a forum with the solved plugin says this.
        has_accepted_answer: z.boolean().optional(),
      })
    )
    .default([]),
})
type SearchPage = z.infer<typeof searchSchema>

const categorySchema = z.object({ id: z.number(), name: z.string(), description_text: z.string().nullish() })
const categoriesSchema = z.object({
  category_list: z.object({
    categories: z.array(categorySchema.extend({ subcategory_list: z.array(categorySchema).nullish() })),
  }),
})
type Category = z.infer<typeof categorySchema>

const userActionsSchema = z.object({
  user_actions: z.array(
    z.object({
      action_type: z.number(),
      created_at: z.string(),
      excerpt: z.string(),
      truncated: z.boolean().nullish(),
      slug: z.string(),
      topic_id: z.number(),
      post_number: z.number(),
      post_id: z.number(),
      reply_to_post_number: z.number().nullable(),
      title: z.string(),
      category_id: z.number().nullish(),
    })
  ),
})

/** A post as a topic, a page of a topic, or the post itself shows it; a removed one says so. */
const postSchema = z.object({
  id: z.number(),
  post_number: z.number(),
  post_type: z.number(),
  username: z.string(),
  name: z.string().nullish(),
  created_at: z.string(),
  cooked: z.string(),
  reads: z.number(),
  reply_count: z.number(),
  reply_to_post_number: z.number().nullish(),
  // Only a forum with the solved plugin says this.
  accepted_answer: z.boolean().optional(),
  actions_summary: z.array(z.object({ id: z.number(), count: z.number().optional() })).optional(),
  hidden: z.boolean().optional(),
  user_deleted: z.boolean().optional(),
})
type Post = z.infer<typeof postSchema>

const topicSchema = z.object({
  id: z.number(),
  slug: z.string(),
  posts_count: z.number(),
  category_id: z.number().nullish(),
  visible: z.boolean().optional(),
  post_stream: z.object({ posts: z.array(postSchema) }),
})
const postsPageSchema = z.object({ post_stream: z.object({ posts: z.array(postSchema) }) })
const repliesSchema = z.array(postSchema)
const summarySchema = z.object({ user_summary: z.object({ likes_received: z.number() }) })
const profileSchema = z.object({ user: z.object({ profile_hidden: z.boolean().optional() }) })

/** Discourse's user actions: a topic the user started, and a reply they posted. */
const NEW_TOPIC = 4
const REPLY = 5

/** A post written by a person, not the forum's own note that a topic was closed or moved. */
const REGULAR_POST = 1

/** The action Discourse counts a like as, in a post's `actions_summary`. */
const LIKE = 2

/** How many of the account's newest topics and replies an import reads: a page of thirty at a time. */
const ACTIVITY_ITEMS = 90

/** How many of a hidden profile's posts the reader counts likes on, a search page at a time. */
const LIKES_POSTS = 200

/** How long the reader waits between two searches for a name. */
const NAMED_SEARCH_GAP_MS = 3000

/** How many posts one page of a search lists. */
const SEARCH_PAGE = 50

/** The most of a found topic's first post the classifier and the writer read: a pasted workflow can run to tens of thousands of characters. */
const THREAD_TEXT_MAX = 6000

/** How many posts of a discussion the writer reads, the oldest first, and the most of each. */
const DISCUSSION_POSTS = 12
const DISCUSSION_TEXT_MAX = 1500

/** How many pages of posts after the last one read a comment poll reads in one topic, twenty a page. */
const COMMENT_PAGES = 3

/** How many items the reader asks the forum for at once: a public forum limits how fast a visitor reads. */
const FETCH_BATCH = 4

/** The longest a read waits when the forum asks it to slow down, before it tries once more; a longer wait fails the read. */
const RATE_LIMIT_WAIT_MAX_S = 60

/**
 * A Discourse forum, read through the public JSON every page of it has, as
 * any visitor reads it: no key, and nothing a visitor cannot see. Threads are
 * topics, searched by their first post; a reply is a post in a topic, named
 * by the topic and its number (shared `discourseItemId`); communities are
 * categories, whose rules are the forum's guidelines and the category's own
 * description. A search shows no views, so a found thread's reach is its
 * first post's likes; a posted item's reach is how many read it. Discourse
 * shows a visitor no one's mentions, so mentions are left out: answers under
 * the account's own posts come with the comments. A forum hides the profile
 * of a user new to it from visitors, and a user can hide their own: that
 * account's posts are then read through the search, which lists them all
 * the same. The categories, the guidelines, a search and a found topic's
 * first post are read once per reader, which lives for one job.
 */
export function discourseReader(forum: Forum): PlatformReader {
  const read = async (path: string) => {
    const response = await request(forum, path, 'application/json')
    return response === null ? null : response.json()
  }
  let categoriesRead: Promise<Map<number, Category>> | undefined
  const categories = () => (categoriesRead ??= read('/categories.json?include_subcategories=true').then(categoriesOf))
  let guidelinesRead: Promise<string> | undefined
  const guidelines = () => (guidelinesRead ??= guidelinesOf(forum))
  const categoryName = async (id: number | null | undefined) => (id == null ? null : ((await categories()).get(id)?.name ?? null))
  const itemUrl = (slug: string, topicId: number, postNumber: number) =>
    postNumber === 1 ? `${forum.origin}/t/${slug}/${topicId}` : `${forum.origin}/t/${slug}/${topicId}/${postNumber}`
  const searches = new Map<string, Promise<SearchPage>>()
  const searched = (q: string, page = 1) => {
    const path = `/search.json?q=${encodeURIComponent(q)}${page === 1 ? '' : `&page=${page}`}`
    const known = searches.get(path)
    if (known) return known
    const asked = read(path).then((json) => searchSchema.parse(json))
    searches.set(path, asked)
    return asked
  }
  const wholePosts = new Map<number, Promise<Post | null>>()
  const wholePost = (id: number) => {
    const known = wholePosts.get(id)
    if (known) return known
    const asked = postBy(read, `/posts/${id}.json`)
    wholePosts.set(id, asked)
    return asked
  }
  /**
   * Whether the forum hides the user's profile from a visitor, which it does
   * for a user new to it and for one who chose so: their activity and summary
   * pages are then not found, like those of no user at all, and the profile
   * says which. No such user is refused.
   */
  const profileHidden = async (handle: string): Promise<boolean> => {
    const profile = await read(`/u/${encodeURIComponent(handle)}.json`)
    if (profile === null) throw refusal(`${forum.name} has no user named ${handle}.`)
    return profileSchema.parse(profile).user.profile_hidden === true
  }
  /** The user's posts since a time as the search lists them, newest first, at most `max`, and whether it lists more. */
  const postsBy = async (handle: string, since: number, max: number) => {
    // Discourse filters by the day only, so a post from earlier that day is left out here.
    const q = `@${handle} after:${new Date(since).toISOString().slice(0, 10)} order:latest`
    const posts: { post: SearchPage['posts'][number]; topic: SearchPage['topics'][number] }[] = []
    for (let page = 1; ; page += 1) {
      const listed = await searched(q, page)
      const topics = new Map(listed.topics.map((topic) => [topic.id, topic]))
      for (const post of listed.posts) {
        const topic = topics.get(post.topic_id)
        if (topic === undefined || Date.parse(post.created_at) < since) continue
        posts.push({ post, topic })
      }
      const more = listed.posts.length >= SEARCH_PAGE
      if (!more || posts.length >= max) return { posts: posts.slice(0, max), more: more || posts.length > max }
    }
  }
  /** The account's own posts read through the search, each one whole from its post: what `activity` reads of a profile a visitor cannot open. */
  const activityBySearch = async (query: ActivityQuery): Promise<ImportedPost[]> => {
    const { posts } = await postsBy(query.handle, query.since, ACTIVITY_ITEMS)
    const items = await inBatches(posts, async ({ post, topic }): Promise<ImportedPost | null> => {
      const whole = await wholePost(post.id)
      // A post deleted since the search listed it.
      if (whole === null) return null
      const first = post.post_number === 1
      const text = htmlText(whole.cooked)
      return {
        externalId: discourseItemId(topic.id, post.post_number),
        parts: [first ? `${topic.title}\n\n${text}`.trim() : text],
        postedAt: Date.parse(post.created_at),
        // The analyst reads the counts per item, as for a profile anyone can open.
        likes: 0,
        reposts: 0,
        replies: 0,
        parentId: first ? null : discourseItemId(topic.id, whole.reply_to_post_number ?? 1),
        url: itemUrl(topic.slug, topic.id, post.post_number),
        community: await categoryName(topic.category_id),
        lang: null,
      }
    })
    return items.flatMap((item) => (item === null ? [] : [item]))
  }

  return {
    platform: 'forum',
    name: 'discourse',

    /**
     * Two searches, by what the query asks. For an account's own terms:
     * every topic started since the query's time, newest first, with no
     * term, since a product's forum is the niche already and its questions
     * rarely say the words of a pillar ("my scenario won't trigger"); the
     * classifier judges what is worth answering, and a found topic names no
     * pillar. For the names of the sponsor's profile (`named`): each name as
     * a phrase, in topics and in the answers under them, so a post that
     * recommends a competitor is found where it is said; it is the post a
     * reply answers, and it carries the name among its topics.
     */
    async search(query: SearchQuery): Promise<FoundThread[]> {
      // Discourse filters by the day only, so a post from earlier that day is left out here.
      const after = new Date(query.since).toISOString().slice(0, 10)
      const kept = query.communities === null ? null : new Set(query.communities.map((name) => name.toLowerCase()))
      const listings = query.named
        ? await inTurn(query.terms, async (term) => ({ term, listed: await searched(`"${term}" after:${after} order:latest`) }))
        : [{ term: null, listed: await searched(`after:${after} in:first order:latest`) }]
      const found: FoundThread[] = []
      const postIds = new Map<string, number>()
      for (const { term, listed } of listings) {
        const topics = new Map(listed.topics.map((topic) => [topic.id, topic]))
        for (const post of listed.posts) {
          const topic = topics.get(post.topic_id)
          const postedAt = Date.parse(post.created_at)
          if (topic === undefined || postedAt < query.since) continue
          // A sweep of the new topics reads first posts; a name is heard in any post.
          if (term === null && post.post_number !== 1) continue
          // Nothing is left to answer where the forum takes no more posts or the asker accepted an answer.
          if (query.open && (topic.closed === true || topic.archived === true || topic.has_accepted_answer === true)) continue
          const community = await categoryName(topic.category_id)
          if (kept !== null && (community === null || !kept.has(community.toLowerCase()))) continue
          const externalId = discourseItemId(topic.id, post.post_number)
          postIds.set(externalId, post.id)
          found.push({
            externalId,
            url: itemUrl(topic.slug, topic.id, post.post_number),
            title: topic.title,
            text: htmlText(post.blurb),
            postedAt,
            author: { handle: post.username, name: post.name || post.username },
            reach: post.like_count,
            community,
            comments: topic.posts_count - 1,
            topics: term === null ? [] : [term],
          })
        }
      }
      // The search shows the start of a post only; the ones kept are read whole, since a question is answered from all of it.
      const whole = await inBatches(rankFound(found, query.limit), async (thread): Promise<FoundThread | null> => {
        const id = postIds.get(thread.externalId)
        const post = id === undefined ? null : await wholePost(id)
        // A post deleted since the search listed it.
        if (post === null) return null
        const text = htmlText(post.cooked)
        // Discourse matches a word's other forms too ("tallies" for Tally): a post that does not say a name as written was not found by it.
        const said = thread.topics.filter((term) => saysName(text, term) || saysName(thread.title ?? '', term))
        if (thread.topics.length > 0 && said.length === 0) return null
        return { ...thread, topics: said, text: cutShort(text, THREAD_TEXT_MAX) }
      })
      return whole.flatMap((thread) => (thread === null ? [] : [thread]))
    },

    async activity(query: ActivityQuery): Promise<ImportedPost[]> {
      const items: ImportedPost[] = []
      for (let offset = 0; offset < ACTIVITY_ITEMS; offset += 30) {
        const path = `/user_actions.json?username=${encodeURIComponent(query.handle)}&filter=${NEW_TOPIC},${REPLY}&offset=${offset}`
        const page = await read(path)
        if (page === null) {
          if (await profileHidden(query.handle)) return activityBySearch(query)
          throw refusal(`${forum.name} shows a visitor none of ${query.handle}'s posts.`)
        }
        const actions = userActionsSchema.parse(page).user_actions
        const fresh = actions.filter((action) => Date.parse(action.created_at) >= query.since)
        // An excerpt cut short is read whole from its post, a batch at a time.
        const whole = await inBatches(
          fresh.filter((action) => action.truncated === true),
          async (action) => [action.post_id, await postBy(read, `/posts/${action.post_id}.json`)] as const
        )
        const texts = new Map(whole.flatMap(([id, post]) => (post === null ? [] : [[id, htmlText(post.cooked)]])))
        for (const action of fresh) {
          const text = texts.get(action.post_id) ?? htmlText(action.excerpt)
          const topic = action.action_type === NEW_TOPIC
          items.push({
            externalId: discourseItemId(action.topic_id, action.post_number),
            parts: [topic ? `${action.title}\n\n${text}`.trim() : text],
            postedAt: Date.parse(action.created_at),
            // A user's actions show no counts: the analyst reads them per item.
            likes: 0,
            reposts: 0,
            replies: 0,
            parentId: topic ? null : discourseItemId(action.topic_id, action.reply_to_post_number ?? 1),
            url: itemUrl(action.slug, action.topic_id, action.post_number),
            community: await categoryName(action.category_id),
            lang: null,
          })
        }
        // A user's actions are listed newest first, so no page is asked for past the first older one.
        if (actions.length < 30 || fresh.length < actions.length) break
      }
      return items
    },

    async comments(query: CommentsQuery): Promise<PlatformComment[]> {
      const comments: PlatformComment[] = []
      // A post that answers the account's reply in the account's own topic is under both; it is read once.
      const seen = new Set(query.known)
      for (const externalId of query.items) {
        const item = discourseItemOf(externalId)
        // A link the operator gave on another forum page names no item; the other items are still read.
        if (item === null) continue
        const posts = item.postNumber === 1 ? await postsAfter(read, item.topicId, query.known) : await repliesTo(read, item)
        for (const post of posts) {
          const id = discourseItemId(item.topicId, post.post_number)
          const at = Date.parse(post.created_at)
          if (post.post_type !== REGULAR_POST || post.hidden === true || seen.has(id) || at < query.since) continue
          seen.add(id)
          comments.push({
            externalId: id,
            parentId: externalId,
            author: { handle: post.username, name: post.name || post.username },
            text: htmlText(post.cooked),
            url: `${forum.origin}/t/${item.topicId}/${post.post_number}`,
            // A post says only the category's id; the account's item it answers knows where it was said.
            community: null,
            likes: likesOf(post),
            at,
          })
        }
      }
      return comments
    },

    async counts(items: readonly CountsQuery[]): Promise<CountedItem[]> {
      const counted = await inBatches(items, async (asked): Promise<CountedItem | null> => {
        const item = discourseItemOf(asked.externalId)
        if (item === null) return null
        if (item.postNumber === 1) {
          const page = await read(`/t/${item.topicId}.json`)
          // A topic gone from the forum, or one its author deleted, is no removal.
          if (page === null) return null
          const topic = topicSchema.parse(page)
          const first = topic.post_stream.posts.find((post) => post.post_number === 1)
          if (first === undefined) return null
          // Hidden by flags or the moderators, or unlisted by them.
          if (first.hidden === true || topic.visible === false) return { externalId: asked.externalId, removed: true }
          return { externalId: asked.externalId, counts: countsOf(first, topic.posts_count - 1) }
        }
        const post = await postBy(read, `/posts/by_number/${item.topicId}/${item.postNumber}.json`)
        if (post === null || post.user_deleted === true) return null
        if (post.hidden === true) return { externalId: asked.externalId, removed: true }
        return { externalId: asked.externalId, counts: countsOf(post, post.reply_count) }
      })
      return counted.flatMap((item) => (item === null ? [] : [item]))
    },

    async account(handle: string): Promise<AccountReach> {
      const summary = await read(`/u/${encodeURIComponent(handle)}/summary.json`)
      if (summary !== null) return { platform: 'forum', likesReceived: summarySchema.parse(summary).user_summary.likes_received }
      if (!(await profileHidden(handle))) throw refusal(`${forum.name} shows a visitor none of ${handle}'s numbers.`)
      // A hidden profile shows no summary: the likes are counted on the posts the search lists.
      const { posts, more } = await postsBy(handle, 0, LIKES_POSTS)
      if (more) {
        throw refusal(
          `${handle}'s profile on ${forum.name} is hidden from visitors, and they posted more than the ${LIKES_POSTS} posts Stepradar counts likes on without it. Turn off "Hide my public profile" in the forum's preferences.`
        )
      }
      return { platform: 'forum', likesReceived: posts.reduce((sum, { post }) => sum + post.like_count, 0) }
    },

    async rules(community: string): Promise<string> {
      const category = [...(await categories()).values()].find((candidate) => candidate.name.toLowerCase() === community.toLowerCase())
      const own = category?.description_text?.trim()
      return own ? `${await guidelines()}\n\n${category?.name}: ${own}` : guidelines()
    },

    async text(externalId: string): Promise<string | null> {
      const item = discourseItemOf(externalId)
      if (item === null) return null
      const post = await postBy(read, `/posts/by_number/${item.topicId}/${item.postNumber}.json`)
      return post === null ? null : cutShort(htmlText(post.cooked), THREAD_TEXT_MAX)
    },

    /** The other posts of the item's topic, the forum's own notes and hidden posts aside: a topic's page shows its first twenty. */
    async discussion(externalId: string): Promise<DiscussionPost[] | null> {
      const item = discourseItemOf(externalId)
      // A link to another page of the forum names no topic, so there is no discussion to read.
      if (item === null) return []
      const page = await read(`/t/${item.topicId}.json`)
      if (page === null) return null
      return topicSchema
        .parse(page)
        .post_stream.posts.filter((post) => post.post_number !== item.postNumber && post.post_type === REGULAR_POST && post.hidden !== true)
        .slice(0, DISCUSSION_POSTS)
        .map((post) => ({
          author: post.username,
          text: cutShort(htmlText(post.cooked), DISCUSSION_TEXT_MAX),
          accepted: post.accepted_answer === true,
        }))
    },

    // A link names its topic, never its category: the topic says.
    async community(externalId: string): Promise<string | null> {
      const item = discourseItemOf(externalId)
      if (item === null) return null
      const page = await read(`/t/${item.topicId}.json`)
      if (page === null) throw refusal(`${forum.name} has no topic ${item.topicId}.`)
      return categoryName(topicSchema.parse(page).category_id)
    },
  }
}

/**
 * One page of the forum; null when the forum has no such page (a deleted
 * topic, a wrong username). Asked to slow down, the read waits as long as
 * the forum says, up to RATE_LIMIT_WAIT_MAX_S, and tries once more.
 */
async function request(forum: Forum, path: string, accept: string, retried = false): Promise<Response | null> {
  const response = await fetch(`${forum.origin}${path}`, { headers: { Accept: accept } })
  if (response.status === 404) return null
  if (response.status === 429) {
    const wait = Number(response.headers.get('Retry-After') ?? RATE_LIMIT_WAIT_MAX_S)
    if (retried || !(wait > 0 && wait <= RATE_LIMIT_WAIT_MAX_S))
      throw new Error(`${forum.name} limits how fast a visitor reads it; the next read tries again.`)
    await new Promise((resolve) => setTimeout(resolve, wait * 1000))
    return request(forum, path, accept, true)
  }
  if (!response.ok) throw new Error(`${forum.name} read failed: ${response.status} ${response.statusText}`)
  return response
}

async function postBy(read: (path: string) => Promise<unknown>, path: string): Promise<Post | null> {
  const page = await read(path)
  return page === null ? null : postSchema.parse(page)
}

/** Every category by its id, subcategories too. */
function categoriesOf(page: unknown): Map<number, Category> {
  const byId = new Map<number, Category>()
  for (const category of categoriesSchema.parse(page).category_list.categories) {
    byId.set(category.id, category)
    for (const sub of category.subcategory_list ?? []) byId.set(sub.id, sub)
  }
  return byId
}

/**
 * The posts in a topic after the last one already read there, in order, up
 * to COMMENT_PAGES pages: every post in a topic answers the account that
 * started it.
 */
async function postsAfter(read: (path: string) => Promise<unknown>, topicId: number, known: ReadonlySet<string>): Promise<Post[]> {
  let after = 1
  for (const id of known) {
    const item = discourseItemOf(id)
    if (item?.topicId === topicId) after = Math.max(after, item.postNumber)
  }
  const posts: Post[] = []
  for (let page = 0; page < COMMENT_PAGES; page += 1) {
    const json = await read(`/t/${topicId}/posts.json?post_number=${after}&asc=true`)
    if (json === null) break
    const batch = postsPageSchema.parse(json).post_stream.posts.filter((post) => post.post_number > after)
    posts.push(...batch)
    const last = batch.at(-1)
    if (last === undefined) break
    after = last.post_number
  }
  return posts
}

/** The posts that answer one post of the account's in a topic: the ones Discourse shows as its replies. */
async function repliesTo(read: (path: string) => Promise<unknown>, item: { topicId: number; postNumber: number }): Promise<Post[]> {
  const post = await postBy(read, `/posts/by_number/${item.topicId}/${item.postNumber}.json`)
  if (post === null) return []
  const page = await read(`/posts/${post.id}/replies.json`)
  return page === null ? [] : repliesSchema.parse(page)
}

function likesOf(post: Post): number {
  return post.actions_summary?.find((action) => action.id === LIKE)?.count ?? 0
}

/** A post's numbers: how many read it, its likes, and the posts that answer it. */
function countsOf(post: Post, replies: number): ItemCounts {
  return { platform: 'forum', reads: post.reads, likes: likesOf(post), replies }
}

/** A text of at most `max` characters, cut at a word and marked as cut. */
function cutShort(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = cut.lastIndexOf(' ')
  return `${cut.slice(0, end > 0 ? end : max).trimEnd()}…`
}

/** Whether a text says a name as written, whatever its case: as whole words, not inside another. */
function saysName(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, 'iu').test(text)
}

/** Each item read one after the other, NAMED_SEARCH_GAP_MS apart: a forum limits how many searches a visitor makes a minute. */
async function inTurn<T, R>(items: readonly T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (const [index, item] of items.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, NAMED_SEARCH_GAP_MS))
    out.push(await read(item))
  }
  return out
}

/** Each item read in order, FETCH_BATCH at a time. */
async function inBatches<T, R>(items: readonly T[], read: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  for (let start = 0; start < items.length; start += FETCH_BATCH)
    out.push(...(await Promise.all(items.slice(start, start + FETCH_BATCH).map(read))))
  return out
}

/**
 * The forum's guidelines as text: Discourse writes them into the page it
 * serves a visitor without JavaScript, between `mainContentOfPage` and the
 * footer. That page is the forum's own template, so a forum that changes it
 * can leave the guidelines unread: the classifier then reads the category's
 * description alone, and says what it found.
 */
async function guidelinesOf(forum: Forum): Promise<string> {
  const response = await request(forum, '/guidelines', 'text/html')
  if (response === null) return ''
  const page = await response.text()
  const start = page.indexOf("itemprop='mainContentOfPage'")
  if (start === -1) return ''
  const end = page.indexOf('<footer', start)
  return htmlText(page.slice(page.indexOf('>', start) + 1, end === -1 ? undefined : end))
}
