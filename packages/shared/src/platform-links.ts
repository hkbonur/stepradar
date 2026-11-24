import { discourseItemId, type Forum } from './forums'
import { placeLabel, type PlatformPlace } from './platforms'

/** Where a link ends: a further path, a query or a fragment may follow the id. */
const END = String.raw`(?:[/?#]|$)`

/**
 * The most specific id a Reddit link names: a comment's (`t1_…`), else its
 * post's (`t3_…`). A comment's link names its post, a slug (or "comment")
 * and the comment: the comment is what a reply answers or what was posted.
 */
function redditLink(url: string): string | null {
  const match = new RegExp(
    String.raw`^https?://(?:www\.|old\.)?reddit\.com/r/[A-Za-z0-9_]+/comments/([a-z0-9]+)(?:/[^/?#]*/([a-z0-9]+))?${END}`
  ).exec(url)
  if (!match?.[1]) return null
  return match[2] ? `t1_${match[2]}` : `t3_${match[1]}`
}

/**
 * A link on the account's forum: on Discourse a topic (`/t/<slug>/<id>`) or
 * a post in it (`/t/<slug>/<id>/<number>`), the topic's first post being the
 * topic (shared `discourseItemId`); on other software, which is read by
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
  if (forum.software === 'other') {
    const path = page.pathname.replace(/\/+$/, '')
    return path === '' ? null : `${path}${page.search}${page.hash}`
  }
  // A slug has a letter in it, so in /t/296315/4 the first number is the topic and the second the post.
  const match = new RegExp(String.raw`^/t/(?:[^/]*[^/\d][^/]*/)?(\d+)(?:/(\d+))?${END}`).exec(`${page.pathname}${page.search}`)
  if (!match?.[1]) return null
  return discourseItemId(Number(match[1]), match[2] === undefined ? 1 : Number(match[2]))
}

function readLink(place: PlatformPlace, url: string): string | null {
  return place.platform === 'forum' ? forumLink(place.forum, url) : redditLink(url)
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
  return place.platform === 'forum' ? forumProfileLink(place.forum, handle) : `https://www.reddit.com/user/${encodeURIComponent(handle)}`
}

/** On Discourse the profile's "About me" is a preference; other software's page is not known. */
function forumProfileEditLink(forum: Forum, handle: string): string | null {
  return forum.software === 'discourse' ? `${forum.origin}/u/${encodeURIComponent(handle)}/preferences/profile` : null
}

/** Where the operator edits the account's profile, where its bio goes; null where Stepradar does not know the page. */
export function profileEditLink(place: PlatformPlace, handle: string): string | null {
  return place.platform === 'forum' ? forumProfileEditLink(place.forum, handle) : 'https://www.reddit.com/settings/profile'
}
