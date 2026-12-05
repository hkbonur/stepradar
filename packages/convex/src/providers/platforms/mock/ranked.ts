import { DAY_MS, type RequestAnswer } from '@stepradar/shared'
import type { Doc } from '../../../_generated/dataModel'

/**
 * The extension's read of ranked threads in mock mode (ADR 0002, ADR 0018):
 * each thread a year-old question in its subreddit that still takes
 * replies, asking for the tool its title names, with the subreddit's rules.
 */
export function mockThreadsAnswer(rows: readonly Doc<'rankedThreads'>[], now: number): Extract<RequestAnswer, { kind: 'read_threads' }> {
  const posts = rows.map((row) => {
    const community = /\/r\/([A-Za-z0-9_]+)\//.exec(row.url)?.[1] ?? 'example'
    return {
      externalId: row.externalId,
      url: row.url,
      title: row.title,
      text: `${row.title}? We collect documents from clients by email and lose track of who sent what. What do you use?`,
      author: { handle: 'mock_asker', name: 'mock_asker' },
      postedAt: now - 365 * DAY_MS,
      comments: 0,
      score: 42,
      community,
      discussion: [],
      closed: false,
    }
  })
  const subreddits = [...new Set(posts.map((post) => post.community))]
  return { kind: 'read_threads', posts, rules: subreddits.map((subreddit) => ({ subreddit, rules: '1. Be helpful.' })) }
}
