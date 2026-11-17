import {
  PROVIDER_KEY_LABELS,
  accountInWords,
  asksAboutSponsor,
  buyerAsk,
  fitVerdict,
  offersWork,
  type HeardFit,
  type ProviderKey,
  type ReplyThread,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { REPLY_SEARCH_PER_SWEEP, skipStale, type BuyerThread } from './replies'
import { workspaceOf } from './workspace'

/**
 * Threads the web search found where no reader reads them whole (ADR 0008):
 * Reddit without its API, a forum on other software. Each is read from its
 * title and the engine's snippet, kept like a found thread (shared
 * `fitVerdict`), and waits as `found` for the operator to paste it, since the
 * writer never drafts from a snippet.
 */

type Reader = { db: QueryCtx['db'] }

/** A thread the web search found, as the snippet tells it, with the classifier's read and the name of the profile its query asked about. */
export interface FoundOnWeb {
  externalId: string
  thread: ReplyThread
  names: string | null
  fit: HeardFit
}

/** What one pass kept, why it dropped the rest, and the likeliest customer to push. */
export interface FoundOutcome {
  kept: number
  stale: number
  dropped: string[]
  buyer: BuyerThread | null
}

/** Which of the ids the account never heard: a thread is answered, passed on or waits once per account. */
export async function unheardIds(ctx: Reader, accountId: Id<'accounts'>, externalIds: readonly string[]): Promise<string[]> {
  const unheard: string[] = []
  for (const externalId of externalIds) {
    const known = await ctx.db
      .query('replies')
      .withIndex('by_account_target', (q) => q.eq('accountId', accountId).eq('inReplyTo', externalId))
      .first()
    if (known === null) unheard.push(externalId)
  }
  return unheard
}

/**
 * Keeps the found threads a customer asks in, the likeliest first and at
 * most REPLY_SEARCH_PER_SWEEP a pass, as `found`; a post that offers or seeks
 * work, or that the classifier reads as no customer's, is dropped with why.
 */
export async function storeFound(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  args: { found: FoundOnWeb[]; now: number; mock: boolean }
): Promise<FoundOutcome> {
  const stale = await skipStale(ctx, account, args.now)
  const { sponsorName, sponsorProfile } = await workspaceOf(ctx, account)
  const unheard = new Set(
    await unheardIds(
      ctx,
      account._id,
      args.found.map((found) => found.externalId)
    )
  )
  const dropped: string[] = []
  const keep: FoundOnWeb[] = []
  for (const found of args.found) {
    if (!unheard.has(found.externalId)) continue
    const about = found.thread.title ?? found.thread.text.slice(0, 60)
    if (offersWork(found.thread)) {
      dropped.push(`${about}: offers or seeks work, not a tool`)
      continue
    }
    const verdict = fitVerdict(found.fit, 'web', asksAboutSponsor(found.thread, sponsorName))
    if (verdict.kind === 'drop') dropped.push(`${about}: ${verdict.reason}`)
    else keep.push(found)
  }
  const buyers: { replyId: Id<'replies'>; found: FoundOnWeb; why: string }[] = []
  const kept = keep.sort((a, b) => b.fit.score - a.fit.score).slice(0, REPLY_SEARCH_PER_SWEEP)
  for (const found of kept) {
    const replyId = await ctx.db.insert('replies', {
      accountId: account._id,
      origin: 'web',
      inReplyTo: found.externalId,
      thread: found.thread,
      ...(found.names === null ? {} : { names: found.names }),
      fit: found.fit,
      status: 'found',
      text: '',
      operatorAsked: false,
      heardAt: args.now,
      mock: args.mock,
    })
    const why = buyerAsk(found.thread, found.fit, { name: sponsorName, competitors: sponsorProfile.competitors })
    if (why !== null) buyers.push({ replyId, found, why })
  }
  const [likeliest] = buyers.sort((a, b) => b.found.fit.score - a.found.fit.score)
  return {
    kept: kept.length,
    stale,
    dropped,
    buyer:
      likeliest === undefined
        ? null
        : {
            replyId: likeliest.replyId,
            about: likeliest.found.thread.title ?? likeliest.found.thread.text,
            community: likeliest.found.thread.community,
            why: likeliest.why,
          },
  }
}

/**
 * The checklist asks once for a key a pass could not run without, on the
 * account that met it; one open item for the key is enough for the
 * workspace, and setting the key ticks it off (`closeKeyItems`).
 */
export async function askForKey(ctx: MutationCtx, account: Doc<'accounts'>, key: ProviderKey, why: string, now: number): Promise<void> {
  const open = await ctx.db
    .query('checklistItems')
    .withIndex('by_status', (q) => q.eq('status', 'open'))
    .collect()
  if (open.some((item) => item.action?.kind === 'set_provider_key' && item.action.key === key)) return
  await ctx.db.insert('checklistItems', {
    accountId: account._id,
    title: `Add the ${PROVIDER_KEY_LABELS[key]} for ${accountInWords(account)}`,
    why,
    status: 'open',
    action: { kind: 'set_provider_key', key },
    createdAt: now,
  })
}

/** A key the operator set ticks off every open item that asked for it. */
export async function closeKeyItems(ctx: MutationCtx, key: ProviderKey, now: number): Promise<void> {
  const open = await ctx.db
    .query('checklistItems')
    .withIndex('by_status', (q) => q.eq('status', 'open'))
    .collect()
  for (const item of open)
    if (item.action?.kind === 'set_provider_key' && item.action.key === key) await ctx.db.patch(item._id, { status: 'done', doneAt: now })
}
