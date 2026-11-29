import {
  DISCUSSION_READ,
  redditSearchUrl,
  type FeedPost,
  type SearchFeedAsk,
  type PostReplyAsk,
  type ReadCommentsAsk,
  type ReadSubredditAsk,
  type RedditPost,
  type RedditReply,
  type SearchRedditAsk,
} from '@stepradar/shared'
import type { FeedPage } from './feed-page'
import type { CommentSeen, OwnComment, PostStart, RedditPage } from './page'

/** Opens a page in the extension's reading tab and reads it (background.ts). */
export type ReadPage = (url: string) => Promise<RedditPage>

/** The extension's tab, for a post: open a page, then run page.ts's functions in it (background.ts). */
export interface Tab {
  open: (url: string) => Promise<void>
  read: () => Promise<RedditPage>
  readX: () => Promise<FeedPage>
  readLinkedIn: () => Promise<FeedPage>
  post: (text: string) => Promise<PostStart>
  find: (user: string, before: string[]) => Promise<CommentSeen>
}

/** How many times the post looks for the comment, a pause apart, before it gives up. */
const FIND_TRIES = 15

/**
 * What a read_subreddit request asks, read on old.reddit: the subreddit's
 * newest posts since the request's time that it does not know, at most its
 * limit, each read whole from its own page, and the rules when asked. A
 * pause between pages keeps the pace a person's. A post whose page cannot
 * be read (removed, deleted) is left out; the subreddit itself unread fails.
 */
export async function readSubreddit(
  ask: ReadSubredditAsk,
  read: ReadPage,
  pause: () => Promise<void>
): Promise<{ posts: RedditPost[]; rules: string | null }> {
  const listing = await read(`https://old.reddit.com/r/${ask.subreddit}/new/`)
  if (listing.kind !== 'listing') throw new Error(`Reddit showed "${unreadableTitle(listing)}" instead of r/${ask.subreddit}.`)
  const fresh = listing.posts.filter((post) => post.postedAt >= ask.since && !ask.known.includes(post.externalId)).slice(0, ask.limit)
  const posts: RedditPost[] = []
  for (const post of fresh) {
    await pause()
    const whole = postOf(await read(post.url))
    if (whole !== null) posts.push(whole)
  }
  return { posts, rules: ask.rules ? await readRules(ask.subreddit, read, pause) : null }
}

/**
 * What a search_reddit request asks, on old.reddit's search over all of
 * Reddit: for each query in turn, its newest page, and each post on it
 * since the request's time that is not known and not read for an earlier
 * query, at most the limit over all queries, read whole with the query that
 * found it. Then the rules of each subreddit those posts are in whose rules
 * are not fresh, once each. A pause between pages keeps the pace a person's.
 * A post whose page cannot be read is left out, and so is a query whose
 * search page Reddit does not show; only a search none of whose pages could
 * be read fails, with what Reddit showed.
 */
export async function searchReddit(
  ask: SearchRedditAsk,
  read: ReadPage,
  pause: () => Promise<void>
): Promise<{ posts: (RedditPost & { query: string })[]; rules: { subreddit: string; rules: string }[] }> {
  const posts: (RedditPost & { query: string })[] = []
  const seen = new Set(ask.known)
  const unread: RedditPage[] = []
  for (const [index, query] of ask.queries.entries()) {
    if (posts.length >= ask.limit) break
    if (index > 0) await pause()
    const listing = await read(redditSearchUrl(query))
    if (listing.kind !== 'listing') {
      unread.push(listing)
      continue
    }
    const fresh = listing.posts.filter((post) => post.postedAt >= ask.since && !seen.has(post.externalId))
    for (const post of fresh.slice(0, ask.limit - posts.length)) {
      seen.add(post.externalId)
      await pause()
      const whole = postOf(await read(post.url))
      if (whole !== null) posts.push({ ...whole, query })
    }
  }
  const [first] = unread
  if (first !== undefined && unread.length === ask.queries.length) {
    throw new Error(`Reddit showed "${unreadableTitle(first)}" instead of its search.`)
  }
  const fresh = new Set(ask.rulesFresh.map((name) => name.toLowerCase()))
  const rules: { subreddit: string; rules: string }[] = []
  for (const subreddit of new Set(posts.map((post) => post.community))) {
    if (fresh.has(subreddit.toLowerCase())) continue
    const said = await readRules(subreddit, read, pause)
    if (said !== null) rules.push({ subreddit, rules: said })
  }
  return { posts, rules }
}

/** Opens a search page of X or LinkedIn in the extension's tab and reads it (background.ts). */
export type ReadFeed = (url: string) => Promise<FeedPage>

/** A site the extension searches for posts (ADR 0013): its name as the operator reads it, and its search for a query. */
export interface FeedSite {
  name: string
  searchUrl: (q: string, since: number) => string
}

/**
 * What a search of X or LinkedIn asks: for each query in turn, its newest
 * page, and each post on it since the request's time that is not known and
 * not kept for an earlier query, at most the limit over all queries, with
 * the query that found it. A search page holds each post whole, so no post
 * is opened. A pause between pages keeps the pace a person's. A query whose
 * page the site does not show is left out; the site's sign-in page fails
 * the request, since no other query would read either, and so does a
 * search none of whose pages could be read.
 */
export async function searchFeed(
  ask: SearchFeedAsk,
  site: FeedSite,
  read: ReadFeed,
  pause: () => Promise<void>
): Promise<{ posts: FeedPost[] }> {
  const posts: FeedPost[] = []
  const seen = new Set(ask.known)
  const unread: string[] = []
  for (const [index, query] of ask.queries.entries()) {
    if (posts.length >= ask.limit) break
    if (index > 0) await pause()
    const page = await read(site.searchUrl(query, ask.since))
    if (page.kind === 'signed-out') throw new Error(`Sign in to ${site.name} in this Chrome first: the extension searches as you.`)
    if (page.kind === 'unreadable') {
      unread.push(page.title)
      continue
    }
    for (const post of page.posts) {
      if (posts.length >= ask.limit) break
      if (post.postedAt < ask.since || seen.has(post.externalId)) continue
      seen.add(post.externalId)
      posts.push({ ...post, query })
    }
  }
  const [first] = unread
  if (first !== undefined && unread.length === ask.queries.length) throw new Error(`${site.name} showed "${first}" instead of its search.`)
  return { posts }
}

/**
 * The replies right under each of the operator's comments in one thread
 * (ADR 0010, decision 3), read on old.reddit from the comment's own page
 * whatever host its link names, and the subreddit's rules when asked. The
 * backend keeps what is new. A comment whose page shows no thread (deleted,
 * removed, behind a gate) is left out, as a sweep leaves out a post; only a
 * thread none of whose comments could be read fails the request.
 */
export async function readComments(
  ask: ReadCommentsAsk,
  read: ReadPage,
  pause: () => Promise<void>
): Promise<{ replies: RedditReply[]; rules: string | null }> {
  const replies: RedditReply[] = []
  const unread: RedditPage[] = []
  for (const item of ask.items) {
    await pause()
    const page = await read(`https://old.reddit.com${new URL(item.url).pathname}`)
    if (page.kind !== 'thread') {
      unread.push(page)
      continue
    }
    replies.push(...page.comments.filter((comment) => comment.parentId === item.externalId))
  }
  const [first] = unread
  if (first !== undefined && unread.length === ask.items.length) {
    throw new Error(`Reddit showed "${unreadableTitle(first)}" instead of your comment in r/${ask.subreddit}.`)
  }
  return { replies, rules: ask.rules ? await readRules(ask.subreddit, read, pause) : null }
}

/**
 * A thread's page as the post Stepradar hears, with its first comments in
 * the page's order, each cut to what the backend takes (shared
 * DISCUSSION_READ); null when the page shows no post.
 */
function postOf(page: RedditPage): RedditPost | null {
  if (page.kind !== 'thread') return null
  const { author, ...rest } = page.post
  const discussion = page.comments
    .slice(0, DISCUSSION_READ.comments)
    .map(({ externalId, author: by, text, url }) => ({ externalId, author: by, text: text.slice(0, DISCUSSION_READ.chars), url }))
  return { ...rest, author: { handle: author, name: author }, discussion }
}

async function readRules(subreddit: string, read: ReadPage, pause: () => Promise<void>): Promise<string | null> {
  await pause()
  const rules = await read(`https://old.reddit.com/r/${subreddit}/about/rules/`)
  return rules.kind === 'rules' ? rules.rules : null
}

function unreadableTitle(page: RedditPage): string {
  return page.kind === 'unreadable' ? page.title : page.kind
}

/**
 * Posts the approved text as a comment on the thread (ADR 0009, decision 5)
 * and reads it back. A comment of the operator's with the same words already
 * there is the answer, so a post whose outcome was not known is never
 * doubled; Reddit's own refusal (too fast, archived, banned) is the failure.
 */
export async function postReply(ask: PostReplyAsk, tab: Tab, pause: () => Promise<void>): Promise<OwnComment & { already: boolean }> {
  await tab.open(`https://old.reddit.com${new URL(ask.threadUrl).pathname}`)
  const start = await tab.post(ask.text)
  if (start.kind === 'signed-out') throw new Error('Sign in to Reddit in this Chrome first: the extension posts as you.')
  if (start.kind === 'closed') throw new Error('The thread takes no more comments: it is locked or archived.')
  if (start.kind === 'already') return { ...start.comment, already: true }
  for (let tries = 0; tries < FIND_TRIES; tries++) {
    await pause()
    const seen = await tab.find(start.user, start.before)
    if (seen.kind === 'found') return { ...seen.comment, already: false }
    if (seen.kind === 'error') throw new Error(`Reddit said: ${seen.message}`)
  }
  throw new Error('Reddit did not show the comment: the extension looks for it before it posts again.')
}
