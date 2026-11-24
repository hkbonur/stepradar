import { accountInWords, memorySentence, memoryTextProblem, sameMemoryText, type MemoryKind } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'

/**
 * An account's rules and facts (shared memory.ts): what the writer reads of
 * them, and what the operator adds and removes on the account's page.
 */

type Reader = { db: QueryCtx['db'] }

/** What the writer reads before every reply and every message to a switcher: every rule and fact of the account. */
export interface WriterMemory {
  rules: string[]
  facts: string[]
}

/** What the account's page of rules and facts reads, and the writer too: every entry, newest first. */
export async function memoryView(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'memories'>[]> {
  const entries = await ctx.db
    .query('memories')
    .withIndex('by_account', (q) => q.eq('accountId', accountId))
    .collect()
  return entries.sort((a, b) => b.createdAt - a.createdAt)
}

export async function writerMemory(ctx: Reader, accountId: Id<'accounts'>): Promise<WriterMemory> {
  const entries = await memoryView(ctx, accountId)
  const texts = (kind: MemoryKind) => entries.filter((entry) => entry.kind === kind).map((entry) => entry.text)
  return { rules: texts('rule'), facts: texts('fact') }
}

/**
 * Stores a rule or a fact the operator wrote on the account's page, as a
 * sentence. Text the entry cannot take, or the same words already kept as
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
  const known = (await memoryView(ctx, account._id)).find((entry) => sameMemoryText(entry.text, text))
  if (known) throw refusal(`${accountInWords(account)} already keeps that: "${known.text}"`)
  return ctx.db.insert('memories', { accountId: account._id, kind: args.kind, text, createdAt: args.now })
}
