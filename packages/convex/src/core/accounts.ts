import { affiliationProblems, needsConnection, placeLabel, placeOf, takenHandleProblem } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { enqueueJob } from '../jobs/queue'
import { refusal } from '../lib/errors'
import type { AccountBrief, PostBrief } from '../providers/llm/types'
import { openFirstItems } from './checklist'
import { communitiesOf } from './communities'
import { accountReader, openConnectItem } from './connections'
import { assertFormat } from './formats'
import { makeBioLink } from './links'
import { planWaits } from './planner'

type Reader = { db: QueryCtx['db'] }

/** The accounts not paused: the ones the crons and a launch work for. */
export async function activeAccounts(ctx: Reader): Promise<Doc<'accounts'>[]> {
  return (await ctx.db.query('accounts').collect()).filter((account) => !account.paused)
}

/** The account as every brief to the writer and the analyst names it. */
export function accountBriefOf(account: Doc<'accounts'>): AccountBrief {
  return {
    name: account.name,
    handle: account.handle,
    platform: account.platform,
    placeName: placeLabel(placeOf(account)),
    niche: account.niche,
    audience: account.audience,
    tone: account.tone,
    bible: account.bible,
    pillars: account.pillars,
  }
}

/** The account's learned voice as the writer reads it for a post or a reply, or null before the analyst learned it. */
export function voiceBriefOf(account: Doc<'accounts'>): PostBrief['voice'] {
  if (!account.voice) return null
  const { language, summary, traits, emoji, hashtags } = account.voice
  return { language, summary, traits, emoji, hashtags }
}

/**
 * How a row names its account (DESIGN.md, identity rule): the mark's
 * platform, the name and the handle, and on a forum the forum, which its
 * links are read against (shared `PlatformPlace`).
 */
export function accountRefOf(account: Doc<'accounts'>) {
  return { _id: account._id, name: account.name, handle: account.handle, ...placeOf(account) }
}

export type AccountRef = ReturnType<typeof accountRefOf>

/** An account's settings, as the operator gives them. */
export type AccountFields = Omit<Doc<'accounts'>, '_id' | '_creationTime' | 'workspaceId' | 'paused' | 'createdAt' | 'voice' | 'strategy'>

/**
 * A new account in the workspace, its first signal poll, its first checklist
 * items (core/checklist.ts), and on a platform that reads it only once the
 * operator lets it, the item that asks. The handle and the place are its
 * links' utm_source and utm_medium, so a handle taken on its platform, or on
 * its forum, is refused.
 */
export async function createAccount(ctx: MutationCtx, workspace: Doc<'workspaces'>, fields: AccountFields): Promise<Doc<'accounts'>> {
  assertFormat(fields)
  assertAffiliation(fields.affiliationLine, workspace.sponsorName)
  const onPlatform = await ctx.db
    .query('accounts')
    .withIndex('by_platform', (q) => q.eq('platform', fields.platform))
    .collect()
  const placed = (account: Pick<AccountFields, 'platform' | 'forum' | 'handle'>) => ({ ...placeOf(account), handle: account.handle })
  const taken = takenHandleProblem(placed(fields), onPlatform.map(placed))
  if (taken !== null) throw refusal(taken)
  const accountId = await ctx.db.insert('accounts', { ...fields, workspaceId: workspace._id, paused: false, createdAt: Date.now() })
  const account = await ctx.db.get(accountId)
  if (!account) throw new Error('account vanished')
  const now = Date.now()
  if (needsConnection(account.platform)) await openConnectItem(ctx, account, now)
  const bioLink = await makeBioLink(ctx, account, workspace)
  await openFirstItems(ctx, account, { reader: await accountReader(ctx, account), bioLink: bioLink.url, now })
  await enqueueJob(ctx, { kind: 'poll_signals', accountId })
  return account
}

/** Why the account plans no post (core/planner `planWaits`), read against its communities; null when it can. */
export async function planWaitsOf(ctx: Reader, account: Doc<'accounts'>): Promise<string | null> {
  return planWaits(placeOf(account), account.cadence, await communitiesOf(ctx, account._id))
}

/** The affiliation line names the sponsor (shared `affiliationProblems`), however the account is saved. */
export function assertAffiliation(line: string, sponsorName: string): void {
  const [problem] = affiliationProblems(line, sponsorName)
  if (problem) throw refusal(problem)
}

/** How many rows one page of an account's deletion removes, inside a mutation's write limit. */
const DELETE_PAGE = 400

/** Every table that keeps rows of an account, each read by an index that starts with the account. */
const ACCOUNT_ROWS = [
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('posts').withIndex('by_account', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('replies').withIndex('by_account_status', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('comments').withIndex('by_account_status', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('signals').withIndex('by_account_status', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('switchers').withIndex('by_account_external', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('accountPosts').withIndex('by_account_posted', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('accountCounts').withIndex('by_account', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('metricSnapshots').withIndex('by_account_time', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('accountSnapshots').withIndex('by_account_time', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('links').withIndex('by_account_kind', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('linkClicks').withIndex('by_account_time', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('journal').withIndex('by_account_time', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('memories').withIndex('by_account_status', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('notifications').withIndex('by_account', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('directives').withIndex('by_account_active', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('messages').withIndex('by_account', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('connections').withIndex('by_account', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('communities').withIndex('by_account_name', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('checklistItems').withIndex('by_account_status', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('suggestionRounds').withIndex('by_account', (q) => q.eq('accountId', id)),
  (ctx: MutationCtx, id: Id<'accounts'>) => ctx.db.query('jobs').withIndex('by_account', (q) => q.eq('accountId', id)),
] as const

/**
 * One page of deleting an account (private/accounts.ts `remove`): up to
 * DELETE_PAGE of the rows Stepradar keeps of it, table by table, and once
 * none is left the account itself. Says whether more remains. Only
 * Stepradar forgets the account: nothing on its platform is touched.
 */
export async function deleteAccountPage(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<{ more: boolean }> {
  let left = DELETE_PAGE
  for (const rowsOf of ACCOUNT_ROWS) {
    const rows = await rowsOf(ctx, accountId).take(left)
    for (const row of rows) await ctx.db.delete(row._id)
    left -= rows.length
    if (left === 0) return { more: true }
  }
  await ctx.db.delete(accountId)
  return { more: false }
}
