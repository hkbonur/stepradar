import type { ReadSubredditAsk, ReadThreadAsk, RedditPost } from '@stepradar/shared'
import type { RedditPage } from './page'

/** Opens a page in the extension's reading tab and reads it (background.ts). */
export type ReadPage = (url: string) => Promise<RedditPage>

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
 * A thread found elsewhere (the web search), read whole on old.reddit
 * whatever host its link names; no post when Reddit no longer shows it, and
 * the subreddit's rules when asked.
 */
export async function readThread(
  ask: ReadThreadAsk,
  read: ReadPage,
  pause: () => Promise<void>
): Promise<{ post: RedditPost | null; rules: string | null }> {
  const link = new URL(ask.url)
  const post = postOf(await read(`https://old.reddit.com${link.pathname}`))
  return { post, rules: ask.rules ? await readRules(ask.subreddit, read, pause) : null }
}

/** A thread's page as the post Stepradar hears; null when the page shows no post. */
function postOf(page: RedditPage): RedditPost | null {
  if (page.kind !== 'thread') return null
  const { author, ...rest } = page.post
  return { ...rest, author: { handle: author, name: author } }
}

async function readRules(subreddit: string, read: ReadPage, pause: () => Promise<void>): Promise<string | null> {
  await pause()
  const rules = await read(`https://old.reddit.com/r/${subreddit}/about/rules/`)
  return rules.kind === 'rules' ? rules.rules : null
}

function unreadableTitle(page: RedditPage): string {
  return page.kind === 'unreadable' ? page.title : page.kind
}
