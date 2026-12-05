import {
  DAY_MS,
  FOLLOW_UP_AFTER_MS,
  SITE_ANSWER_KINDS,
  SITE_ANSWER_LIMIT,
  type BacklinkMessagePurpose,
  type ContactWay,
  type SiteAnswerKind,
} from '@stepradar/shared'
import type { Infer } from 'convex/values'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { refusal } from '../lib/errors'
import type { draftedMessageValidator, siteAnswerValidator } from '../lib/validators'
import type { UnreadBacklinkMessagePurpose } from '../providers/llm/types'
import { backlinkOf } from './backlinkList'

/**
 * What the operator does with a backlink after the first message (ADR
 * 0014, the operator's answers of 2026-12-05): the one follow-up, a week
 * after contact with no answer; the site's answer, pasted in and answered
 * when it is not a no; and asking a site that lost the sponsor to put it
 * back, once. Each message is refused, in the operator's words, where it
 * does not belong.
 */

/** A day as the operator reads it in a refusal. */
function dayWords(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

/**
 * What a message of this purpose is written for on this backlink, or why
 * none is: the first only while new and not a directory; the follow-up once,
 * a week after an email or a form with no answer; asking back once, for a
 * lost one; an answer to a site answer that is not a no.
 */
export function purposeFor(backlink: Doc<'backlinks'>, purpose: BacklinkMessagePurpose, now: number): UnreadBacklinkMessagePurpose {
  const { status } = backlink
  const earlier = backlink.message?.text ?? null
  switch (purpose) {
    case 'first':
      if (status.kind !== 'new') throw refusal('A first message is drafted only for a new backlink.')
      if (backlink.selfServe)
        throw refusal('Anyone can add a listing to this directory: submit your product there, then mark it submitted.')
      return { kind: 'first' }
    case 'follow_up': {
      const refused = followUpRefusal(backlink, now)
      if (refused !== null) throw refusal(refused)
      return { kind: 'follow_up', earlier }
    }
    case 'ask_back':
      if (status.kind !== 'lost') throw refusal('Asking back is only for a backlink that lost your product.')
      if (backlink.askedBack !== undefined) throw refusal('You asked this site once already.')
      return { kind: 'ask_back', found: status.found, left: status.left }
    case 'answer': {
      const answer = backlink.siteAnswer
      if (status.kind !== 'contacted' || answer === undefined)
        throw refusal('An answer is drafted only to what a site you wrote to wrote back.')
      if (answer.kind === 'declined') throw refusal('They said no: mark it, and nothing more is drafted for this site.')
      return { kind: 'answer', siteAnswer: { text: answer.text, kind: answer.kind }, earlier }
    }
  }
}

/**
 * Why no follow-up is drafted for a backlink now, or null when one may be:
 * once, a week after an email or a form with no answer, and never after
 * asking a site back.
 */
function followUpRefusal(backlink: Doc<'backlinks'>, now: number): string | null {
  const { status } = backlink
  if (status.kind !== 'contacted') return 'A follow-up is drafted only for a site you wrote to.'
  if (status.contacted.way === 'submitted') return 'A listing you submitted gets no follow-up.'
  if (backlink.askedBack !== undefined) return 'You asked this site back once: there is no follow-up to that.'
  if (backlink.siteAnswer !== undefined) return 'They wrote back: answer that instead.'
  if (backlink.followedUpAt !== undefined) return 'The follow-up went out already: there is never a second.'
  const opens = status.contacted.at + FOLLOW_UP_AFTER_MS
  if (now < opens) return `The follow-up can be drafted on ${dayWords(opens)}, a week after you wrote.`
  return null
}

/** What a backlink waits on the operator for, in the order the inbox lists them (core/inbox.ts). */
export const BACKLINK_WAITS = ['answer', 'lost', 'follow_up', 'new'] as const
export type BacklinkWait = (typeof BACKLINK_WAITS)[number]

/**
 * What a backlink waits on the operator for, or null: a new one, to write
 * to; a site answer, to answer and say it was sent, or to mark when it says no; a
 * lost one, to ask back or let go; a follow-up that may be drafted, until it
 * is sent.
 */
export function backlinkWaits(backlink: Doc<'backlinks'>, now: number): BacklinkWait | null {
  const { status } = backlink
  if (status.kind === 'new') return 'new'
  if (status.kind === 'lost') return 'lost'
  if (status.kind !== 'contacted') return null
  const answer = backlink.siteAnswer
  if (answer !== undefined) return answer.sentAt === null ? 'answer' : null
  return followUpRefusal(backlink, now) === null ? 'follow_up' : null
}

type DraftedMessage = Infer<typeof draftedMessageValidator>

/** Keeps a drafted message where its purpose keeps it, in place of an earlier one; an answer goes with the site answer it answers. */
export async function storeBacklinkMessage(
  ctx: MutationCtx,
  backlinkId: Id<'backlinks'>,
  purpose: BacklinkMessagePurpose,
  message: DraftedMessage
): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  switch (purpose) {
    case 'first':
      return ctx.db.patch(backlinkId, { message })
    case 'follow_up':
      return ctx.db.patch(backlinkId, { followUp: message })
    case 'ask_back':
      return ctx.db.patch(backlinkId, { askBack: message })
    case 'answer':
      if (backlink.siteAnswer === undefined) throw new Error(`backlink ${backlinkId} has no site answer to answer`)
      return ctx.db.patch(backlinkId, { siteAnswer: { ...backlink.siteAnswer, answer: message } })
  }
}

/** The operator sent the follow-up: there is never a second. */
export async function markFollowedUp(ctx: MutationCtx, backlinkId: Id<'backlinks'>, now: number): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  if (backlink.status.kind !== 'contacted') throw refusal('A follow-up goes only to a site you wrote to.')
  if (backlink.followedUpAt !== undefined) throw refusal('The follow-up went out already.')
  await ctx.db.patch(backlinkId, { followedUpAt: now })
}

/**
 * The operator asked a site that lost the sponsor to put it back: contacted
 * again and read again each week, live only on more than the page had left
 * (core/backlinkLive.ts), and never asked twice.
 */
export async function markAskedBack(ctx: MutationCtx, backlinkId: Id<'backlinks'>, way: ContactWay, now: number): Promise<void> {
  const { status, askedBack } = await backlinkOf(ctx, backlinkId)
  if (status.kind !== 'lost') throw refusal('Only a backlink that lost your product can be asked back.')
  if (askedBack !== undefined) throw refusal('You asked this site once already.')
  await ctx.db.patch(backlinkId, {
    status: { kind: 'contacted', contacted: { at: now, way }, checkedAt: null },
    askedBack: { at: now, left: status.left },
  })
}

/** The operator sent the answer drafted to what the site wrote: the backlink waits on the site again. */
export async function markAnswered(ctx: MutationCtx, backlinkId: Id<'backlinks'>, now: number): Promise<void> {
  const { siteAnswer } = await backlinkOf(ctx, backlinkId)
  if (siteAnswer === undefined || siteAnswer.kind === 'declined')
    throw refusal('There is no answer to send: they said no, or wrote nothing.')
  await ctx.db.patch(backlinkId, { siteAnswer: { ...siteAnswer, sentAt: now } })
}

/** What a site answer is before the session reads it: text the operator pasted, within the limit, from a site they wrote to. */
export function siteAnswerText(backlink: Doc<'backlinks'>, text: string): string {
  const pasted = text.trim()
  if (backlink.status.kind !== 'contacted') throw refusal('Paste what a site wrote back once you wrote to it.')
  if (pasted === '') throw refusal('Paste what they wrote.')
  if (pasted.length > SITE_ANSWER_LIMIT) throw refusal(`Paste at most ${SITE_ANSWER_LIMIT} characters: their answer, not the whole thread.`)
  return pasted
}

/** Keeps a site answer read by the session, in place of an earlier one and its drafted answer. */
export async function storeSiteAnswer(
  ctx: MutationCtx,
  backlinkId: Id<'backlinks'>,
  answer: Omit<Infer<typeof siteAnswerValidator>, 'answer' | 'sentAt'>
): Promise<void> {
  const backlink = await backlinkOf(ctx, backlinkId)
  if (backlink.status.kind !== 'contacted') throw refusal('This backlink moved on while its answer was read.')
  await ctx.db.patch(backlinkId, { siteAnswer: { ...answer, answer: null, sentAt: null } })
}

/** How the operator reached a backlink's site, where its status still says; a site that said no was written to, by email or its form. */
function contactWayOf(backlink: Doc<'backlinks'>): ContactWay | null {
  const { status } = backlink
  switch (status.kind) {
    case 'new':
    case 'said_no':
      return null
    case 'let_go':
      return status.contacted?.way ?? null
    default:
      return status.contacted.way
  }
}

/** What a site wrote back, as kept or as the operator marked it: a site marked as saying no, with nothing pasted, declined. */
function answerKindOf(backlink: Doc<'backlinks'>): SiteAnswerKind | null {
  if (backlink.siteAnswer !== undefined) return backlink.siteAnswer.kind
  return backlink.status.kind === 'said_no' ? 'declined' : null
}

/** Whether the operator wrote to a backlink's site, whatever became of it since. A site that said no was written to. */
function wasContacted(backlink: Doc<'backlinks'>): boolean {
  return backlink.status.kind === 'said_no' || contactWayOf(backlink) !== null
}

/** The middle of some numbers, or the mean of the two middle ones; null for none. */
function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b)
  const lower = sorted[Math.ceil(sorted.length / 2) - 1]
  const upper = sorted[Math.floor(sorted.length / 2)]
  if (lower === undefined || upper === undefined) return null
  return (lower + upper) / 2
}

/**
 * What became of the backlinks, for the outreach numbers on the Backlinks
 * page, derived from the rows: how many were kept and written to, how many
 * sites wrote back and what, how many are live or lost, and the median days
 * from writing to live. The live check reads a page each week, so those days
 * are good to the week.
 */
export function outreachNumbers(rows: Doc<'backlinks'>[]) {
  const contacted = rows.filter(wasContacted)
  const kinds = contacted.flatMap((backlink) => answerKindOf(backlink) ?? [])
  // A listing submitted to a directory gets no answer: the share that wrote back leaves it out.
  const answerable = contacted.filter((backlink) => contactWayOf(backlink) !== 'submitted')
  const daysToLive = rows.flatMap(({ status }) => (status.kind === 'live' ? [(status.at - status.contacted.at) / DAY_MS] : []))
  return {
    kept: rows.length,
    contacted: contacted.length,
    answerable: answerable.length,
    answered: kinds.length,
    // Each kind of site answer and how many wrote it, in SITE_ANSWER_KINDS' order.
    answers: SITE_ANSWER_KINDS.map((kind) => ({ kind, count: kinds.filter((other) => other === kind).length })),
    live: daysToLive.length,
    lost: rows.filter(({ status }) => status.kind === 'lost').length,
    daysToLive: median(daysToLive),
  }
}
