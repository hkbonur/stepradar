import { discourseItemId, type Forum } from './forums'
import { placeLabel, type Platform, type PlatformPlace } from './platforms'

/** Where a link ends: a further path, a query or a fragment may follow the id. */
const END = String.raw`(?:[/?#]|$)`

/**
 * One reader per platform for what the operator posted: the most specific id
 * a link names (a Reddit comment's, not its post's). A forum's is `forumLink`.
 */
const LINKS: Record<Exclude<Platform, 'forum'>, (url: string) => string | null> = {
  x: (url) => {
    const match = new RegExp(String.raw`^https?://(?:www\.|mobile\.)?(?:x|twitter)\.com/[A-Za-z0-9_]{1,15}/status/(\d+)${END}`).exec(url)
    return match?.[1] ?? null
  },
  linkedin: (url) => {
    const update = /^https?:\/\/(?:www\.)?linkedin\.com\/feed\/update\/urn:li:(activity|share|ugcPost):(\d+)/.exec(url)
    if (update?.[1] && update[2]) return `urn:li:${update[1]}:${update[2]}`
    const post = /^https?:\/\/(?:www\.)?linkedin\.com\/posts\/[^_/]+_[^/]*-(activity|share|ugcPost)-(\d+)/.exec(url)
    return post?.[1] && post[2] ? `urn:li:${post[1]}:${post[2]}` : null
  },
  // A comment's link names its post, a slug (or "comment") and the comment: the comment is what a reply answers or what was posted.
  reddit: (url) => {
    const match = new RegExp(
      String.raw`^https?://(?:www\.|old\.)?reddit\.com/r/[A-Za-z0-9_]+/comments/([a-z0-9]+)(?:/[^/?#]*/([a-z0-9]+))?${END}`
    ).exec(url)
    if (!match?.[1]) return null
    return match[2] ? `t1_${match[2]}` : `t3_${match[1]}`
  },
  hackernews: (url) => {
    const match = /^https?:\/\/news\.ycombinator\.com\/item\?id=(\d+)/.exec(url)
    return match?.[1] ?? null
  },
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
  return place.platform === 'forum' ? forumLink(place.forum, url) : LINKS[place.platform](url)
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

/** Someone's public page on each platform, where the operator writes to them; a forum's is `forumProfileLink`'s. */
const PROFILE_LINKS: Record<Exclude<Platform, 'forum'>, (handle: string) => string> = {
  x: (handle) => `https://x.com/${encodeURIComponent(handle)}`,
  reddit: (handle) => `https://www.reddit.com/user/${encodeURIComponent(handle)}`,
  hackernews: (handle) => `https://news.ycombinator.com/user?id=${encodeURIComponent(handle)}`,
  linkedin: (handle) => `https://www.linkedin.com/in/${encodeURIComponent(handle)}/`,
}

/** Someone's page on a forum where Stepradar knows the software's address for it. */
function forumProfileLink(forum: Forum, handle: string): string | null {
  return forum.software === 'discourse' ? `${forum.origin}/u/${encodeURIComponent(handle)}` : null
}

/** Someone's public page on the place, where the operator writes to them; null where Stepradar does not know the page. */
export function profileLink(place: PlatformPlace, handle: string): string | null {
  return place.platform === 'forum' ? forumProfileLink(place.forum, handle) : PROFILE_LINKS[place.platform](handle)
}

/** Where the operator edits a profile on each platform; a forum's is `forumProfileEditLink`'s. */
const PROFILE_EDIT_LINKS: Record<Exclude<Platform, 'forum'>, (handle: string) => string> = {
  x: () => 'https://x.com/settings/profile',
  reddit: () => 'https://www.reddit.com/settings/profile',
  // Hacker News edits the "about" on the user's own page, signed in.
  hackernews: (handle) => `https://news.ycombinator.com/user?id=${encodeURIComponent(handle)}`,
  linkedin: (handle) => `https://www.linkedin.com/in/${encodeURIComponent(handle)}/`,
}

/** On Discourse the profile's "About me" is a preference; other software's page is not known. */
function forumProfileEditLink(forum: Forum, handle: string): string | null {
  return forum.software === 'discourse' ? `${forum.origin}/u/${encodeURIComponent(handle)}/preferences/profile` : null
}

/** Where the operator edits the account's profile, where its bio goes; null where Stepradar does not know the page. */
export function profileEditLink(place: PlatformPlace, handle: string): string | null {
  return place.platform === 'forum' ? forumProfileEditLink(place.forum, handle) : PROFILE_EDIT_LINKS[place.platform](handle)
}
