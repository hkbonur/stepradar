import { forumHost, type Forum, type PlatformPlace } from '@stepradar/shared'
import { providersMode } from '../../lib/env'
import { discourseForumAt, discourseReader } from './discourse'
import { hackerNewsReader } from './hackernews'
import { mockReader } from './mock'
import { READER_CAPABILITIES, type PlatformReader, type ReaderCapability } from './types'

/**
 * The reader of the account's place. Reddit is read only through the
 * extension (ADR 0010, decision 3): its sweep and a community's rules arrive
 * as requests (core/requests.ts), so the backend's own Reddit reader reads
 * nothing. X runs by hand until its API tier is chosen (docs/plan.md,
 * decision 3), and LinkedIn has no read API without partner access, so
 * neither reads anything: each of their steps is manual. A forum on
 * Discourse is read through its public JSON; one on other software reads
 * nothing, like LinkedIn.
 */
export function platformReader(place: PlatformPlace): PlatformReader {
  return providersMode() === 'mock' ? mockReader(place) : realReader(place)
}

/** The place's real reader whatever the mode, for the Providers page. */
export function realReader(place: PlatformPlace): PlatformReader {
  switch (place.platform) {
    case 'reddit':
      return { platform: 'reddit', name: 'extension' }
    case 'hackernews':
      return hackerNewsReader
    case 'x':
      return { platform: 'x', name: 'none' }
    case 'linkedin':
      return { platform: 'linkedin', name: 'none' }
    case 'forum':
      return place.forum.software === 'discourse' ? discourseReader(place.forum) : { platform: 'forum', name: 'none' }
  }
}

/**
 * The forum at an https origin, as the setup finds it (`discourseForumAt`);
 * in mock mode every forum is a Discourse forum named by its host, so the
 * mock reader reads it.
 */
export async function forumAt(origin: string): Promise<Forum> {
  if (providersMode() === 'mock') return { origin, name: forumHost({ origin }), software: 'discourse' }
  return discourseForumAt(origin)
}

/** What a reader can do, in the order of its contract. */
export function capabilitiesOf(reader: PlatformReader): ReaderCapability[] {
  return READER_CAPABILITIES.filter((capability) => reader[capability] !== undefined)
}

export { MOCK_HISTORY_SIZE, mockXHistory } from './mock/history'
export {
  cannotRead,
  type CommentsQuery,
  type FoundThread,
  type HeardMention,
  type PlatformComment,
  type PlatformReader,
  type ReaderCapability,
  type SearchQuery,
} from './types'
