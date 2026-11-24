import type { Forum } from '@stepradar/shared'
import type { CommentsQuery, PlatformComment } from '../types'

const COMMENTS = [
  'Can you show how to retry a failed webhook step?',
  'Which form tool is that? Does it work with Zapier?',
  'This saved my Monday. Subscribed.',
  'What about error handling when the client never answers?',
]

const COMMENTERS = ['dana_ops', 'tomtries', 'priya_builds', 'kai_automates']

/** The comments under each mock item on a forum: two to four of a fixed set, an hour apart, seeded by the item's id. */
export function mockComments(forum: Forum) {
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
            url: `${forum.origin}/t/mock/${externalId}`,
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
