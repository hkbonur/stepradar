import { discourseItemId, type Forum } from './forums'
import { placeLabel, type PlatformPlace } from './platforms'

/** Where a link ends: a further path, a query or a fragment may follow the id. */
const END = String.raw`(?:[/?#]|$)`

/** A Reddit link to a post, or to a comment under it: the post's id, then the comment's when it names one. */
const REDDIT_LINK = new RegExp(
  String.raw`^https?://(?:www\.|old\.)?reddit\.com/r/[A-Za-z0-9_]+/comments/([a-z0-9]+)(?:/[^/?#]*/([a-z0-9]+))?${END}`
)

/**
 * The most specific id a Reddit link names: a comment's (`t1_…`), else its
 * post's (`t3_…`). A comment's link names its post, a slug (or "comment")
 * and the comment: the comment is what a reply answers or what was posted.
 */
function redditLink(url: string): string | null {
  const match = REDDIT_LINK.exec(url)
  if (!match?.[1]) return null
  return match[2] ? `t1_${match[2]}` : `t3_${match[1]}`
}

/** The post (`t3_…`) a Reddit link is under, a comment's link too; null for no Reddit link. */
export function redditPostOf(url: string): string | null {
  const post = REDDIT_LINK.exec(url)?.[1]
  return post === undefined ? null : `t3_${post}`
}

/** An inSided topic's link: its category and its slug, each ending in its id (`/how-do-i-3/form-retries-54071`). */
const INSIDED_TOPIC = /^\/[a-z0-9-]+-\d+\/[a-z0-9-]*?-?(\d+)\/?$/

/**
 * A link on the account's forum: on Discourse a topic (`/t/<slug>/<id>`) or
 * a post in it (`/t/<slug>/<id>/<number>`), the topic's first post being the
 * topic (shared `discourseItemId`); on inSided a topic by its category and
 * slug, and a reply in it by `?postid=`; on other software, which is read by
 * hand, the page itself, by its path, query and fragment, which may name
 * one post of a thread.
 */
function forumLink(forum: Forum, url: string): string | null {
  let page: URL
  try {
    page = new URL(url)
  } catch {
    return null
  }
  if (page.origin !== forum.origin) return null
  if (forum.software === 'insided') {
    const topic = INSIDED_TOPIC.exec(page.pathname)?.[1]
    if (topic === undefined) return null
    const reply = page.searchParams.get('postid')
    return discourseItemId(Number(topic), reply !== null && /^\d+$/.test(reply) ? Number(reply) : 1)
  }
  if (forum.software === 'other') {
    const path = page.pathname.replace(/\/+$/, '')
    return path === '' ? null : `${path}${page.search}${page.hash}`
  }
  // A slug has a letter in it, so in /t/296315/4 the first number is the topic and the second the post.
  const match = new RegExp(String.raw`^/t/(?:[^/]*[^/\d][^/]*/)?(\d+)(?:/(\d+))?${END}`).exec(`${page.pathname}${page.search}`)
  if (!match?.[1]) return null
  return discourseItemId(Number(match[1]), match[2] === undefined ? 1 : Number(match[2]))
}

/** A post on X by its status id, on x.com or twitter.com: the id is the post's, whoever's handle the link names. */
const X_LINK = new RegExp(String.raw`^https?://(?:www\.|mobile\.)?(?:x|twitter)\.com/[A-Za-z0-9_]{1,15}/status/(\d+)${END}`)

/** The id of a post on X a link names (its status id); null for no link to one. */
function xLink(url: string): string | null {
  return X_LINK.exec(url)?.[1] ?? null
}

/** A LinkedIn post's urn kinds: a share, a post made in LinkedIn's own editor (ugcPost), or the activity either is shown as. */
const LINKEDIN_URN = String.raw`(activity|share|ugcPost)`

/**
 * The urn of a LinkedIn post a link names (`urn:li:share:…`): its feed link
 * (`/feed/update/urn:li:share:…`) or its public one (`/posts/<who>_<slug>-share-…`).
 * Null for no link to one.
 */
export function linkedinPostOf(url: string): string | null {
  const update = new RegExp(String.raw`^https?://(?:www\.)?linkedin\.com/feed/update/urn:li:${LINKEDIN_URN}:(\d+)`).exec(url)
  if (update?.[1] && update[2]) return `urn:li:${update[1]}:${update[2]}`
  const post = new RegExp(String.raw`^https?://(?:www\.)?linkedin\.com/posts/[^/?#]*-${LINKEDIN_URN}-(\d+)`).exec(url)
  return post?.[1] && post[2] ? `urn:li:${post[1]}:${post[2]}` : null
}

function readLink(place: PlatformPlace, url: string): string | null {
  switch (place.platform) {
    case 'forum':
      return forumLink(place.forum, url)
    case 'reddit':
      return redditLink(url)
    case 'x':
      return xLink(url)
    case 'linkedin':
      return linkedinPostOf(url)
  }
}

/**
 * The link the operator gives for what they posted: none, one to their reply
 * on the account's platform with the id the comments under it are read by,
 * or one the backend refuses and the studio flags as it is typed.
 */
export type PostedLink = { kind: 'none' } | { kind: 'link'; url: string; externalId: string } | { kind: 'invalid'; problem: string }

export function parsePostedLink(place: PlatformPlace, url: string | undefined): PostedLink {
  const link = url?.trim()
  if (!link) return { kind: 'none' }
  const externalId = readLink(place, link)
  if (externalId === null) return { kind: 'invalid', problem: `That is no link to your item on ${placeLabel(place)}.` }
  return { kind: 'link', url: link, externalId }
}

/** Someone's page on a forum where Stepradar knows the software's address for it. */
function forumProfileLink(forum: Forum, handle: string): string | null {
  return forum.software === 'discourse' ? `${forum.origin}/u/${encodeURIComponent(handle)}` : null
}

/** Someone's public page on the place, where the operator writes to them; null where Stepradar does not know the page. */
export function profileLink(place: PlatformPlace, handle: string): string | null {
  switch (place.platform) {
    case 'forum':
      return forumProfileLink(place.forum, handle)
    case 'reddit':
      return `https://www.reddit.com/user/${encodeURIComponent(handle)}`
    case 'x':
      return `https://x.com/${encodeURIComponent(handle)}`
    // A LinkedIn author is a person (in/<slug>) or a company page (company/<slug>), and keeps which in its handle; the
    // slug is as LinkedIn's own links write it, already escaped.
    case 'linkedin':
      return `https://www.linkedin.com/${handle.startsWith('company/') ? handle : `in/${handle}`}/`
  }
}
