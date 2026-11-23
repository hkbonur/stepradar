import type { PlatformPlace } from '@stepradar/shared'
import { mockXHistory } from './history'
import { mockComments } from './items'
import { mockMentions, mockXSearch } from './listen'
import { mockSearch } from './search'
import type { ActivityQuery, PlatformReader } from '../types'
import { HN_GUIDELINES } from '../guidelines'

/** A mock subreddit's rules: kind words, and no self-promotion outside the weekly thread. */
async function mockRedditRules(community: string): Promise<string> {
  return [`Be kind in r/${community}.`, 'Search before you post.', 'No self-promotion or advertising outside the weekly thread.'].join('\n')
}

/** A mock forum's guidelines and a category's description, as a Discourse forum shows them. */
async function mockForumRules(community: string): Promise<string> {
  return [
    'Be civil, and criticize ideas, not people.',
    'No spam and no advertising: share your own product only where it answers the question.',
    `${community}: ask one question per topic, with what you tried, and mark the reply that solved it.`,
  ].join('\n')
}

const activity = async (query: ActivityQuery) => mockXHistory(query).filter((post) => post.postedAt >= query.since)

/**
 * Each platform's mock reader, deterministic from its inputs. A mock reads
 * what its platform's real reader reads: Hacker News searches and reads the
 * account's posts and their comments; Reddit searches its subreddits and
 * reads their rules, as the extension does in real mode; X searches, hears its mentions and reads its history as its API
 * reader will once its tier is chosen; a Discourse forum searches, and reads
 * the account and its comments; LinkedIn, which has no read API, and a forum
 * on other software read nothing, so their steps are manual in mock mode
 * too.
 */
export function mockReader(place: PlatformPlace): PlatformReader {
  switch (place.platform) {
    case 'reddit':
      return { platform: place.platform, name: 'mock', search: mockSearch('reddit'), rules: mockRedditRules }
    case 'hackernews':
      return {
        platform: place.platform,
        name: 'mock',
        search: mockSearch('hackernews'),
        activity,
        comments: mockComments(place),
        rules: async () => HN_GUIDELINES,
      }
    case 'x':
      return {
        platform: place.platform,
        name: 'mock',
        search: mockXSearch,
        mentions: mockMentions,
        activity,
        comments: mockComments(place),
      }
    case 'linkedin':
      return { platform: place.platform, name: 'mock' }
    case 'forum':
      if (place.forum.software === 'other') return { platform: place.platform, name: 'mock' }
      return {
        platform: place.platform,
        name: 'mock',
        search: mockSearch('forum'),
        activity,
        comments: mockComments(place),
        rules: mockForumRules,
      }
  }
}
