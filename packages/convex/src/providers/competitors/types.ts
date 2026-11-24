/**
 * A competitor community's reader (CONTEXT.md, "Competitor community"): read
 * only, public pages only, no sign-in. It lists the questions a listing page
 * shows, newest activity first, and reads one question whole; the pass
 * (internal/competitors.ts) chooses which to read.
 */

/** A question as a listing shows it: its id on the site and its link. */
export interface ListedQuestion {
  externalId: string
  url: string
}

/** A question read whole: its asker as the site shows them, their words, and when they asked. */
export interface CommunityQuestion {
  externalId: string
  url: string
  title: string
  text: string
  /** The asker's name as the site shows it, as both handle and name: these sites show one name. */
  author: { handle: string; name: string }
  /** The asker's public page on the site, where it has one. */
  profileUrl: string | null
  postedAt: number
}

export interface CompetitorCommunityReader {
  readonly name: string
  /** How many listing pages a pass may read to find new questions. */
  readonly pages: number
  /** The questions one listing page shows, in its order, the first page being 1. */
  listing(page: number): Promise<ListedQuestion[]>
  /** One question whole; null when the site no longer shows it, or it is no one asking (an article). */
  question(listed: ListedQuestion): Promise<CommunityQuestion | null>
}
