import type { Platform, PlatformPlace } from '@stepradar/shared'
import type { CommentsQuery, PlatformComment } from '../types'

const COMMENTS = [
  'Can you show how to retry a failed webhook step?',
  'Which form tool is that? Does it work with Zapier?',
  'This saved my Monday. Subscribed.',
  'What about error handling when the client never answers?',
]

const COMMENTERS = ['dana_ops', 'tomtries', 'priya_builds', 'kai_automates']

/** Where a mock comment is on its platform; a forum's are on the forum. */
const COMMENT_URLS: Record<Exclude<Platform, 'forum'>, (id: string, author: string) => string> = {
  x: (id, author) => `https://x.com/${author}/status/${id}`,
  linkedin: (id) => `https://www.linkedin.com/feed/update/urn:li:comment:${id}`,
  reddit: (id) => `https://www.reddit.com/r/mock/comments/mock/comment/${id}/`,
  hackernews: (id) => `https://news.ycombinator.com/item?id=${id}`,
}

function commentUrl(place: PlatformPlace, id: string, author: string): string {
  return place.platform === 'forum' ? `${place.forum.origin}/t/mock/${id}` : COMMENT_URLS[place.platform](id, author)
}

/** The comments under each mock item: two to four of a fixed set, an hour apart, seeded by the item's id. */
export function mockComments(place: PlatformPlace) {
  return async (query: CommentsQuery): Promise<PlatformComment[]> =>
    query.items.flatMap((parentId) => {
      const seed = hash(parentId)
      return COMMENTS.slice(0, 2 + (seed % 3)).flatMap((text, index) => {
        const at = Date.now() - index * 3_600_000
        if (at < query.since) return []
        const externalId = `${parentId}-c${index}`
        const handle = COMMENTERS[(seed + index) % COMMENTERS.length]
        if (handle === undefined) throw new Error('the mock has no commenters')
        return [
          {
            externalId,
            parentId,
            author: { handle, name: handle },
            text,
            url: commentUrl(place, externalId, handle),
            community: null,
            at,
          },
        ]
      })
    })
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return Math.abs(h >>> 0)
}
