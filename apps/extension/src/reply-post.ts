import type { PostReplyAsk } from '@stepradar/shared'
import { BackendRefusal } from './backend'
import { messageOf } from './errors'
import type { CommentSeen, OwnComment } from './page'
import type { Tab } from './sweep'

/**
 * Posting a reply the operator approved (ADR 0009, decision 5), so that it
 * goes out once whatever fails after. Once the comment may have been
 * submitted, the request is failed only with Reddit's own words under the
 * box: what the extension knows of it is kept in Chrome by reply id, the
 * comment once Reddit shows it, and told to the backend until it hears it,
 * at each alarm and on every request to post that reply again. A reply
 * kept that way is never submitted again before the extension looked for it.
 */

/** The comment as the backend hears it (shared ANSWER_SCHEMAS.post_reply). */
export type PostedAnswer = OwnComment & { already: boolean }

/**
 * What the extension keeps of a reply it posted, until the backend heard it:
 * submitted, with who submitted it when known, or shown,
 * with the request to tell (null once the backend no longer waits for it)
 * and when to try again.
 */
type HeldPost =
  | { kind: 'submitted'; requestId: string; subreddit: string; at: number; submitter: Submitter | null }
  | { kind: 'shown'; requestId: string | null; subreddit: string; at: number; answer: PostedAnswer; tries: number; nextAt: number }

/** Who submitted a comment and which of their comments the thread showed before (page.ts `PostStart`), to know it by. */
type Submitter = { user: string; before: string[] }

/** The posts kept, by reply id. */
export type HeldPosts = Record<string, HeldPost>

export interface Posting {
  held: { load: () => Promise<HeldPosts>; save: (posts: HeldPosts) => Promise<void> }
  backend: { answer: (requestId: string, answer: PostedAnswer) => Promise<void>; fail: (requestId: string, why: string) => Promise<void> }
  tab: Tab
  /** The pause between two looks for the comment just submitted. */
  pause: () => Promise<void>
  now: () => number
  note: (outcome: string) => Promise<void>
}

/** How many times the post looks for the comment, a pause apart, before it leaves the request for a later look. */
const FIND_TRIES = 15
/** How long the first retry of telling the backend waits, doubled each time up to RETRY_MAX_MS. */
const RETRY_BASE_MS = 30_000
const RETRY_MAX_MS = 30 * 60_000
/** How long a post is kept unheard: past the backend's 14 days nothing asks for it any more (core/requests.ts). */
const HELD_MS = 14 * 24 * 60 * 60_000
/** The backend's refusal of an answer to a request answered before (core/requests.ts `claimedRequest`): heard already. */
const ANSWERED_ALREADY = 'This request was answered already.'

/** Tells the backend of every post kept whose retry is due; forgets those kept past HELD_MS. Runs before each claim. */
export async function tellHeld(posting: Posting): Promise<void> {
  const posts = await posting.held.load()
  const now = posting.now()
  for (const [replyId, post] of Object.entries(posts)) {
    if (now - post.at > HELD_MS) {
      delete posts[replyId]
      continue
    }
    if (post.kind === 'shown' && post.requestId !== null && post.nextAt <= now) await tell(posts, replyId, post, post.requestId, posting)
  }
  await posting.held.save(posts)
}

/**
 * Does a request to post a reply. A reply already shown is told as this
 * request's answer, never posted again. One submitted for this same request
 * is looked for, and the request left claimed while Reddit does not show it,
 * so the backend hands it out again. One submitted for an earlier request,
 * which the operator pressed Submit again after, is looked for, then posted
 * as new (the post finds a comment with the same words first).
 */
export async function postApproved(requestId: string, ask: PostReplyAsk, posting: Posting): Promise<void> {
  const posts = await posting.held.load()
  try {
    await post(posts, requestId, ask, posting)
  } finally {
    await posting.held.save(posts)
  }
}

async function post(posts: HeldPosts, requestId: string, ask: PostReplyAsk, posting: Posting): Promise<void> {
  const { tab } = posting
  const kept = posts[ask.replyId]
  const thread = `https://old.reddit.com${new URL(ask.threadUrl).pathname}`
  if (kept?.kind === 'shown') return tell(posts, ask.replyId, kept, requestId, posting)
  if (kept?.kind === 'submitted') {
    const comment = await lookFor(kept, thread, tab)
    if (comment !== null) return shown(posts, requestId, ask, { ...comment, already: kept.requestId !== requestId }, posting)
    if (kept.requestId === requestId) return posting.note(unseen(ask))
    delete posts[ask.replyId]
  }

  try {
    await tab.open(thread)
  } catch (error) {
    return failBefore(requestId, ask, messageOf(error), posting)
  }
  // Kept before Reddit's box is touched: a submit whose outcome is lost is never repeated.
  posts[ask.replyId] = { kind: 'submitted', requestId, subreddit: ask.subreddit, at: posting.now(), submitter: null }
  await posting.held.save(posts)
  const start = await tab.post(ask.text).catch((error: unknown) => ({ kind: 'lost' as const, why: messageOf(error) }))
  switch (start.kind) {
    case 'lost':
      return posting.note(`Could not tell whether your reply in r/${ask.subreddit} went out (${start.why}): ${LOOKS_AGAIN}`)
    case 'signed-out':
      delete posts[ask.replyId]
      return failBefore(requestId, ask, 'Sign in to Reddit in this Chrome first: the extension posts as you.', posting)
    case 'closed':
      delete posts[ask.replyId]
      return failBefore(requestId, ask, 'The thread takes no more comments: it is locked or archived.', posting)
    case 'already':
      return shown(posts, requestId, ask, { ...start.comment, already: true }, posting)
    case 'submitted':
      break
  }
  posts[ask.replyId] = {
    kind: 'submitted',
    requestId,
    subreddit: ask.subreddit,
    at: posting.now(),
    submitter: { user: start.user, before: start.before },
  }
  await posting.held.save(posts)
  for (let tries = 0; tries < FIND_TRIES; tries++) {
    await posting.pause()
    // A look the page could not run counts as not shown yet: the post went out, or may have.
    const seen = await tab.find(start.user, start.before).catch((): CommentSeen => ({ kind: 'waiting' }))
    if (seen.kind === 'found') return shown(posts, requestId, ask, { ...seen.comment, already: false }, posting)
    // Reddit's words under the box (too fast, banned) most likely mean it took no comment, and the operator needs them to
    // act on, so the request fails with them. The submit stays kept all the same: the next Submit looks for the comment first.
    if (seen.kind === 'error') {
      await posting.backend.fail(requestId, `Reddit said: ${seen.message}`)
      return posting.note(`Could not post in r/${ask.subreddit}: Reddit said: ${seen.message}`)
    }
  }
  return posting.note(unseen(ask))
}

/**
 * The operator's comment a submit left in the thread, once Reddit shows it.
 * Null while it does not, and when the thread cannot be read now: either
 * way the reply is not submitted again, and the operator reads why.
 */
async function lookFor(kept: Extract<HeldPost, { kind: 'submitted' }>, thread: string, tab: Tab): Promise<OwnComment | null> {
  if (kept.submitter === null) return null
  try {
    await tab.open(thread)
    const seen = await tab.find(kept.submitter.user, kept.submitter.before)
    return seen.kind === 'found' ? seen.comment : null
  } catch {
    return null
  }
}

const LOOKS_AGAIN = 'the extension looks for it before it posts, and never posts it twice.'

function unseen(ask: PostReplyAsk): string {
  return `Submitted your reply in r/${ask.subreddit}, but Reddit does not show it yet: ${LOOKS_AGAIN}`
}

/** A failure before anything reached Reddit's box: the request fails with why, and may be asked again. */
async function failBefore(requestId: string, ask: PostReplyAsk, why: string, posting: Posting): Promise<void> {
  await posting.backend.fail(requestId, why)
  await posting.note(`Could not post in r/${ask.subreddit}: ${why}`)
}

/** The comment Reddit shows, kept, then told to the backend. */
async function shown(posts: HeldPosts, requestId: string, ask: PostReplyAsk, answer: PostedAnswer, posting: Posting): Promise<void> {
  const post: HeldPost = { kind: 'shown', requestId, subreddit: ask.subreddit, at: posting.now(), answer, tries: 0, nextAt: 0 }
  posts[ask.replyId] = post
  await posting.held.save(posts)
  await tell(posts, ask.replyId, post, requestId, posting)
}

/**
 * Tells the backend of a comment shown, as the answer to `requestId`. Heard,
 * or heard before, it is forgotten. A request the backend refuses to hear
 * (no longer claimed, gone, or the answer refused) keeps the post with no
 * request, so the next request to post that reply is answered with it. A
 * backend not reached is told again after a pause that doubles each time.
 */
async function tell(
  posts: HeldPosts,
  replyId: string,
  post: Extract<HeldPost, { kind: 'shown' }>,
  requestId: string,
  posting: Posting
): Promise<void> {
  const where = `r/${post.subreddit}`
  try {
    await posting.backend.answer(requestId, post.answer)
  } catch (error) {
    if (error instanceof BackendRefusal && error.message === ANSWERED_ALREADY) {
      delete posts[replyId]
      return
    }
    if (error instanceof BackendRefusal && (error.status === 400 || error.status === 409)) {
      posts[replyId] = { ...post, requestId: null }
      return posting.note(
        `Posted your reply in ${where}, but Stepradar no longer waits for it (${error.message}). Press Post to Reddit again to record it: it is not posted twice.`
      )
    }
    const now = posting.now()
    posts[replyId] = { ...post, requestId, tries: post.tries + 1, nextAt: now + Math.min(RETRY_BASE_MS * 2 ** post.tries, RETRY_MAX_MS) }
    return posting.note(`Posted your reply in ${where}, but could not tell Stepradar (${messageOf(error)}): the extension tells it again.`)
  }
  delete posts[replyId]
  await posting.note(post.answer.already ? `Your reply in ${where} was there already.` : `Posted your reply in ${where}.`)
}
