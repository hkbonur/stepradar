import type { PlatformPlace } from '@stepradar/shared'
import { mockActivity } from './activity'
import { mockComments } from './items'
import { mockSearch } from './search'
import type { ActivityQuery, PlatformReader } from '../types'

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

const activity = async (query: ActivityQuery) => mockActivity(query).filter((post) => post.postedAt >= query.since)

/**
 * Each platform's mock reader, deterministic from its inputs. A mock reads
 * what its platform's real reader reads: Reddit searches its subreddits and
 * reads their rules, as the extension does in real mode; X and LinkedIn
 * search, with no community around a post; a Discourse forum
 * searches, and reads the account and its comments; an inSided forum reads
 * its new topics, never by words, and its rules; a forum on other software
 * reads nothing, so its steps are manual in mock mode too.
 */
export function mockReader(place: PlatformPlace): PlatformReader {
  if (place.platform !== 'forum') {
    if (place.platform === 'reddit') return { platform: place.platform, name: 'mock', search: mockSearch('reddit'), rules: mockRedditRules }
    // X and LinkedIn only search, as the extension does in real mode: a post there has no community and no rules (ADR 0013).
    return { platform: place.platform, name: 'mock', search: mockSearch(place.platform) }
  }
  if (place.forum.software === 'other') return { platform: place.platform, name: 'mock' }
  if (place.forum.software === 'insided') {
    const search = mockSearch('forum')
    return { platform: place.platform, name: 'mock', search: async (query) => (query.named ? [] : search(query)), rules: mockForumRules }
  }
  return {
    platform: place.platform,
    name: 'mock',
    search: mockSearch('forum'),
    activity,
    comments: mockComments(place.forum),
    rules: mockForumRules,
  }
}
