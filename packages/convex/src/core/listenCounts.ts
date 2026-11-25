import { DAY_MS, LISTEN_COUNTS_DAYS, keptNothing, type ListenCount, type ListenPlace } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { accountRefOf, type AccountRef } from './accounts'
import { sameCommunity } from './communities'

/**
 * What the listener read and kept in each place (shared `ListenPlace`), by
 * day: the account's page shows the last LISTEN_COUNTS_DAYS of each
 * community and each search query, so the operator can drop a community
 * where nobody is a customer. A thread counts once it is decided: kept for a
 * reply or dropped; one held back by rules not yet read, or by a sweep's
 * limit, is read again and counted then.
 */

type Reader = { db: QueryCtx['db'] }

/** How many rows past the window one count deletes, so a count stays small. */
const FORGET_PER_COUNT = 50

/** The UTC midnight that starts the day of `at`. */
function dayOf(at: number): number {
  return at - (at % DAY_MS)
}

function samePlace(a: ListenPlace, b: ListenPlace): boolean {
  if (a.kind === 'community' && b.kind === 'community') return sameCommunity(a.name, b.name)
  if (a.kind === 'search' && b.kind === 'search') return a.query === b.query
  return false
}

/** Adds what one pass decided to today's counts of each place, and forgets the days past the window. */
export async function countHeard(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  decided: { place: ListenPlace; kept: boolean }[],
  now: number
): Promise<void> {
  const old = await ctx.db
    .query('listenCounts')
    .withIndex('by_account_day', (q) => q.eq('accountId', accountId).lt('day', dayOf(now) - LISTEN_COUNTS_DAYS * DAY_MS))
    .take(FORGET_PER_COUNT)
  for (const row of old) await ctx.db.delete(row._id)
  if (decided.length === 0) return
  const day = dayOf(now)
  const today = await ctx.db
    .query('listenCounts')
    .withIndex('by_account_day', (q) => q.eq('accountId', accountId).eq('day', day))
    .collect()
  for (const { place, kept } of decided) {
    const row = today.find((candidate) => samePlace(candidate.place, place))
    if (row === undefined) {
      const fields = { accountId, day, place, read: 1, kept: kept ? 1 : 0 }
      today.push({ ...fields, _id: await ctx.db.insert('listenCounts', fields), _creationTime: now })
      continue
    }
    row.read += 1
    if (kept) row.kept += 1
    await ctx.db.patch(row._id, { read: row.read, kept: row.kept })
  }
}

/**
 * What the listener read and kept in each place over the last LISTEN_COUNTS_DAYS: each community by name, each search
 * query, and the oldest day still counted: the first one, while counting began within the window.
 */
export async function listenCountsOf(
  ctx: Reader,
  accountId: Id<'accounts'>,
  now: number
): Promise<{
  since: number | null
  communities: { name: string; count: ListenCount }[]
  searches: { query: string; count: ListenCount }[]
}> {
  const rows = await ctx.db
    .query('listenCounts')
    .withIndex('by_account_day', (q) => q.eq('accountId', accountId).gt('day', dayOf(now) - LISTEN_COUNTS_DAYS * DAY_MS))
    .collect()
  const summed: { place: ListenPlace; count: ListenCount }[] = []
  for (const row of rows) {
    const known = summed.find((entry) => samePlace(entry.place, row.place))
    if (known === undefined) summed.push({ place: row.place, count: { read: row.read, kept: row.kept } })
    else known.count = { read: known.count.read + row.read, kept: known.count.kept + row.kept }
  }
  return {
    since: rows.reduce<number | null>((first, row) => (first === null || row.day < first ? row.day : first), null),
    communities: summed.flatMap(({ place, count }) => (place.kind === 'community' ? [{ name: place.name, count }] : [])),
    searches: summed
      .flatMap(({ place, count }) => (place.kind === 'search' ? [{ query: place.query, count }] : []))
      .sort((a, b) => b.count.read - a.count.read),
  }
}

/** A place where the listener read, with the account it read for. */
interface PlaceCount {
  account: AccountRef
  place: ListenPlace
  count: ListenCount
}

/** How many places the empty inbox names as having found someone, or as having found nobody. */
const PLACES_NAMED = 3

/**
 * Since when the counts run: the first day counted while it is inside the
 * window, else the whole window, since older days are forgotten; none
 * before the first sweep counted anything.
 */
type Counted = { kind: 'since'; day: number } | { kind: 'window'; days: number } | { kind: 'none' }

function countedFrom(first: number | null, now: number): Counted {
  if (first === null) return { kind: 'none' }
  if (first <= dayOf(now) - (LISTEN_COUNTS_DAYS - 1) * DAY_MS) return { kind: 'window', days: LISTEN_COUNTS_DAYS }
  return { kind: 'since', day: first }
}

/**
 * What the listener did for the accounts that listen, for the empty inbox
 * to say in words: what it read and kept over the counts' window, where it
 * found someone, and where it read often and found nobody (shared
 * `keptNothing`). Only what the counts show; nothing is proposed.
 */
export async function listeningSummary(ctx: Reader, accounts: Doc<'accounts'>[], now: number) {
  const listening = accounts.filter((account) => !account.paused)
  let first: number | null = null
  const places: PlaceCount[] = []
  for (const account of listening) {
    const counts = await listenCountsOf(ctx, account._id, now)
    if (counts.since !== null && (first === null || counts.since < first)) first = counts.since
    const ref = accountRefOf(account)
    for (const { name, count } of counts.communities) places.push({ account: ref, place: { kind: 'community', name }, count })
    for (const { query, count } of counts.searches) places.push({ account: ref, place: { kind: 'search', query }, count })
  }
  return {
    accounts: listening.length,
    counted: countedFrom(first, now),
    read: places.reduce((sum, { count }) => sum + count.read, 0),
    kept: places.reduce((sum, { count }) => sum + count.kept, 0),
    found: places
      .filter(({ count }) => count.kept > 0)
      .sort((a, b) => b.count.kept - a.count.kept)
      .slice(0, PLACES_NAMED),
    quiet: places
      .filter(({ count }) => keptNothing(count))
      .sort((a, b) => b.count.read - a.count.read)
      .slice(0, PLACES_NAMED),
  }
}
