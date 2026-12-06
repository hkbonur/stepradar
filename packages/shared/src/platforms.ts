import type { Forum } from './forums'

/** Where an account takes part (CONTEXT.md, "Platform"). */
export const PLATFORMS = ['reddit', 'forum'] as const
export type Platform = (typeof PLATFORMS)[number]

/** The platforms that are one site, each with one name; a forum is a site of its own. */
export type SitePlatform = Exclude<Platform, 'forum'>

/** The platforms that are one site, by name. */
export const PLATFORM_LABELS: Record<SitePlatform, string> = { reddit: 'Reddit' }

/**
 * Each platform as a kind, where the operator picks one or reads where
 * something came from: "Reddit", "Forum". Every forum is its own site with
 * its own name, so a forum is named by its place (`placeLabel`), or as a
 * kind, never as "Forum" in a sentence about one account.
 */
export const PLATFORM_KIND_LABELS: Record<Platform, string> = { ...PLATFORM_LABELS, forum: 'Forum' }

/** Each platform in a sentence about the platform, not one account: "a post on Reddit", "a post on a forum". */
export const PLATFORM_IN_WORDS: Record<Platform, string> = { ...PLATFORM_LABELS, forum: 'a forum' }

/**
 * Where an account takes part: a site (Reddit), or a forum and
 * which forum, since every forum is its own site with its own links, users
 * and rules.
 */
export type PlatformPlace = { platform: SitePlatform } | { platform: 'forum'; forum: Forum }

/**
 * An account's place from a row that keeps its forum beside its platform
 * (the accounts table's `forum`, present on a forum account only). A forum
 * account without its forum, or another account with one, is a broken row.
 */
export function placeOf(account: { platform: Platform; forum?: Forum }): PlatformPlace {
  if (account.platform !== 'forum') {
    if (account.forum !== undefined) throw new Error(`a ${PLATFORM_LABELS[account.platform]} account has a forum`)
    return { platform: account.platform }
  }
  if (account.forum === undefined) throw new Error('a forum account has no forum')
  return { platform: 'forum', forum: account.forum }
}

/** Whether two places are one: the same platform, and on a forum the same forum. */
export function samePlace(a: PlatformPlace, b: PlatformPlace): boolean {
  if (a.platform === 'forum' && b.platform === 'forum') return a.forum.origin === b.forum.origin
  return a.platform === b.platform
}

/** A place as the operator reads it: the forum's name, or the site's (Reddit). */
export function placeLabel(place: PlatformPlace): string {
  return place.platform === 'forum' ? place.forum.name : PLATFORM_LABELS[place.platform]
}

/**
 * An account's handle as its platform spells it: the pattern the setup
 * checks, the prefix the studio writes it with, and what the field asks for.
 */
export const PLATFORM_HANDLES: Record<Platform, { pattern: RegExp; rule: string; prefix: string; hint: string }> = {
  reddit: {
    pattern: /^[A-Za-z0-9_-]{3,20}$/,
    rule: '3 to 20 letters, digits, dashes or underscores',
    prefix: 'u/',
    hint: 'Your Reddit username, without u/.',
  },
  // Discourse usernames are letters, digits, dots, dashes and underscores; other forums allow spaces.
  forum: {
    pattern: /^[^\s@/][^@/]{0,58}[^\s@/]$/,
    rule: '2 to 60 characters, with no @ or slash',
    prefix: '@',
    hint: 'Your username on the forum, without the @.',
  },
}

/** The handle as typed or pasted, without the prefix its platform writes it with (u/ada, @ada). */
export function bareHandle(typed: string, platform: Platform): string {
  const handle = typed.trim()
  const prefix = PLATFORM_HANDLES[platform].prefix
  return handle.startsWith(prefix) ? handle.slice(prefix.length) : handle
}

/** A community as its platform writes it: r/n8n on Reddit, a forum's category by its name. */
export function communityLabel(platform: Platform, name: string): string {
  return platform === 'reddit' ? `r/${name}` : name
}

/** The handle as its platform writes it: u/ada on Reddit, @ada on a forum. */
export function handleOf(account: { platform: Platform; handle: string }): string {
  return `${PLATFORM_HANDLES[account.platform].prefix}${account.handle}`
}

/**
 * An account by its handle, where the operator reads it among others or in a
 * sentence: on a forum with the forum's name, since one handle can sit on
 * several forums under the same mark ("@onurhkb on n8n Community").
 */
export function accountInWords(account: { platform: Platform; forum?: Forum; handle: string }): string {
  const place = placeOf(account)
  return place.platform === 'forum' ? `${handleOf(account)} on ${place.forum.name}` : handleOf(account)
}
