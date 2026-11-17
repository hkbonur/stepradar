import { MEMORY_KINDS, accountTitle, memorySentence, memoryTextProblem, sameMemoryText, type MemoryKind } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'

/**
 * An account's rules and facts (shared memory.ts): what the writer reads of
 * them, and what the operator adds and retires on the account's page.
 */

type Reader = { db: QueryCtx['db'] }

/** How many entries of one kind the writer reads, newest first, so its prompt stays short. */
const WRITER_ENTRIES_MAX = 10

/** What the writer reads before every reply and every message to a switcher: the operator's rules and facts in force. */
export interface WriterMemory {
  rules: string[]
  facts: string[]
}

/** The account's active entries of one kind, newest first. */
async function activeEntries(ctx: Reader, accountId: Id<'accounts'>, kind: MemoryKind): Promise<Doc<'memories'>[]> {
  const rows = await ctx.db
    .query('memories')
    .withIndex('by_account_kind_status', (q) => q.eq('accountId', accountId).eq('kind', kind).eq('status', 'active'))
    .collect()
  return rows.sort((a, b) => b.createdAt - a.createdAt)
}

export async function writerMemory(ctx: Reader, accountId: Id<'accounts'>): Promise<WriterMemory> {
  const texts = async (kind: MemoryKind) =>
    (await activeEntries(ctx, accountId, kind)).slice(0, WRITER_ENTRIES_MAX).map((entry) => entry.text)
  return { rules: await texts('rule'), facts: await texts('fact') }
}

/**
 * Stores a rule or a fact the operator wrote on the account's page, as a
 * sentence. Text the entry cannot take, or the same words already active as
 * either kind, is refused.
 */
export async function addMemory(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  args: { kind: MemoryKind; text: string; now: number }
): Promise<Id<'memories'>> {
  const problem = memoryTextProblem(args.text)
  if (problem !== null) throw refusal(problem)
  const text = memorySentence(args.text)
  for (const kind of MEMORY_KINDS) {
    const known = (await activeEntries(ctx, account._id, kind)).find((entry) => sameMemoryText(entry.text, text))
    if (known) throw refusal(`${accountTitle(account)} already keeps that: "${known.text}"`)
  }
  return ctx.db.insert('memories', { accountId: account._id, kind: args.kind, text, status: 'active', createdAt: args.now })
}

/** The operator takes a rule or a fact back: the row stays, retired, and the writer no longer reads it. */
export async function retireMemory(ctx: MutationCtx, memoryId: Id<'memories'>, now: number): Promise<void> {
  const entry = await ctx.db.get(memoryId)
  if (!entry) throw new Error(`memory ${memoryId} not found`)
  if (entry.status !== 'active') throw refusal('This entry is no longer active.')
  await ctx.db.patch(entry._id, { status: 'retired', retiredAt: now })
}

/** What the account's page of rules and facts reads: every entry, active and retired, newest first. */
export async function memoryView(ctx: Reader, account: Doc<'accounts'>): Promise<Doc<'memories'>[]> {
  const entries = await ctx.db
    .query('memories')
    .withIndex('by_account_status', (q) => q.eq('accountId', account._id))
    .collect()
  return entries.sort((a, b) => b.createdAt - a.createdAt)
}
