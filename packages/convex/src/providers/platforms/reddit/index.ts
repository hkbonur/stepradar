import type { ProviderKeys } from '../../../core/keys'
import type { PlatformReader, ReaderConnection } from '../types'
import { redditActivity, redditComments, redditMentions } from './account'
import { redditAppSession, redditSession } from './oauth'
import { redditRules, redditSearch } from './search'

/**
 * Reddit, through its OAuth API: search as the app for any account, and once
 * the operator connected the account, search as it, hear its mentions, and
 * read its own items and comments and the answers in its inbox, refreshing
 * the grant once per reader. The app's keys are
 * the operator's (core/keys.ts), read where each request is made.
 */
export function redditReader(connection: ReaderConnection | null, keys: ProviderKeys): PlatformReader {
  if (connection === null) {
    const app = redditAppSession(keys)
    return {
      platform: 'reddit',
      name: 'oauth (app)',
      search: (query) => redditSearch(app, query),
      rules: (community) => redditRules(app, community),
    }
  }
  const session = redditSession(keys, connection.refreshToken)
  return {
    platform: 'reddit',
    name: 'oauth',
    search: (query) => redditSearch(session, query),
    mentions: (query) => redditMentions(session, query),
    activity: (query) => redditActivity(session, query),
    comments: (query) => redditComments(session, query),
    rules: (community) => redditRules(session, community),
  }
}
