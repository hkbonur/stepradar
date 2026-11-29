import { forumHost, type Forum, type PlatformPlace } from '@stepradar/shared'
import { providersMode } from '../../lib/env'
import { discourseForumAt, discourseReader } from './discourse'
import { insidedForumAt, insidedReader } from './insided'
import { mockReader } from './mock'
import { READER_CAPABILITIES, type PlatformReader, type ReaderCapability } from './types'

/**
 * The reader of the account's place. Reddit, X and LinkedIn are read only
 * through the extension (ADR 0010, decision 3; ADR 0013): a sweep and a
 * community's rules arrive as requests (core/requests.ts), so the backend's
 * own reader of those sites reads nothing. A forum on Discourse is read through its public JSON, one on
 * inSided through the pages a visitor reads; one on other software reads
 * nothing: each of its steps is manual.
 */
export function platformReader(place: PlatformPlace): PlatformReader {
  return providersMode() === 'mock' ? mockReader(place) : realReader(place)
}

/** The place's real reader whatever the mode. */
export function realReader(place: PlatformPlace): PlatformReader {
  if (place.platform !== 'forum') return { platform: place.platform, name: 'extension' }
  if (place.forum.software === 'discourse') return discourseReader(place.forum)
  if (place.forum.software === 'insided') return insidedReader(place.forum)
  return { platform: 'forum', name: 'none' }
}

/**
 * The forum at an https origin, as the setup or a sweep finds it: Discourse
 * (`discourseForumAt`), else inSided (`insidedForumAt`), else other
 * software; in mock mode every forum is a Discourse forum named by its host,
 * so the mock reader reads it.
 */
export async function forumAt(origin: string): Promise<Forum> {
  if (providersMode() === 'mock') return { origin, name: forumHost({ origin }), software: 'discourse' }
  const forum = await discourseForumAt(origin)
  if (forum.software !== 'other') return forum
  return (await insidedForumAt(origin)) ?? forum
}

/**
 * Whether the account's forum is looked at again by its sweep: one on other
 * software when the account was set up may run software a reader reads now,
 * as community.zapier.com did once the inSided reader came (slice 72). Only
 * in real mode: the mock reads no site.
 */
export function readsForumAgain(account: { forum?: Forum }): boolean {
  return account.forum?.software === 'other' && providersMode() === 'real'
}

/** What a reader can do, in the order of its contract. */
export function capabilitiesOf(reader: PlatformReader): ReaderCapability[] {
  return READER_CAPABILITIES.filter((capability) => reader[capability] !== undefined)
}

export {
  cannotRead,
  type CommentsQuery,
  type FoundThread,
  type PlatformComment,
  type PlatformReader,
  type ReaderCapability,
  type SearchQuery,
} from './types'
