import { DRAFT_CHAT_LIMITS, askInFlight } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { refusal } from '../lib/errors'

/**
 * The draft chat (CONTEXT.md, "Draft chat", ADR 0012): the operator talks
 * with Claude about one reply draft that waits, to improve it or to ask
 * about it, and the session answers each message (internal/draftChat.ts).
 * A turn holds the message, the draft as the operator's editor held it, and
 * the answer. One turn waits at a time per draft. An answer's revised draft
 * goes into the editor only when the operator uses it: nothing here changes
 * the reply.
 */

type Reader = { db: QueryCtx['db'] }

/** The draft's turns, oldest first. */
export function turnsOf(ctx: Reader, replyId: Id<'replies'>): Promise<Doc<'draftChatTurns'>[]> {
  return ctx.db
    .query('draftChatTurns')
    .withIndex('by_reply', (q) => q.eq('replyId', replyId))
    .collect()
}

/**
 * The operator's message about a draft, kept as a turn that waits for
 * Claude, unless the message is empty or too long, the draft no longer
 * waits, or the last turn still waits for an answer that may come.
 */
export async function sendDraftMessage(
  ctx: MutationCtx,
  args: { replyId: Id<'replies'>; message: string; draft: string },
  now: number
): Promise<Id<'draftChatTurns'>> {
  const message = args.message.trim()
  if (message === '') throw refusal('Write what you want to ask or change first.')
  if (message.length > DRAFT_CHAT_LIMITS.message)
    throw refusal(`A message is at most ${DRAFT_CHAT_LIMITS.message} characters; this one is ${message.length}.`)
  const reply = await ctx.db.get(args.replyId)
  if (reply === null) throw new Error(`reply ${args.replyId} not found`)
  if (reply.status !== 'draft') throw refusal('This draft no longer waits for you, so Claude takes no message about it.')
  const last = (await turnsOf(ctx, args.replyId)).at(-1)
  if (last?.answer.kind === 'waiting' && askInFlight(last.askedAt, now))
    throw refusal('Claude is still answering your last message: send this one once it has.')
  return ctx.db.insert('draftChatTurns', {
    accountId: reply.accountId,
    replyId: args.replyId,
    message,
    draft: args.draft,
    askedAt: now,
    answer: { kind: 'waiting' },
  })
}

/** Keeps Claude's answer to a turn, or why none came. */
export async function answerTurn(
  ctx: MutationCtx,
  turnId: Id<'draftChatTurns'>,
  answer: Exclude<Doc<'draftChatTurns'>['answer'], { kind: 'waiting' }>
): Promise<void> {
  await ctx.db.patch(turnId, { answer })
}
