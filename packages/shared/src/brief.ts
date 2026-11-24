/**
 * The brief on a reply draft and the draft chat (CONTEXT.md, "Brief" and
 * "Draft chat", ADR 0012): what the operator's Claude session reads of a
 * draft's thread before the operator posts, and what it says when they ask
 * about the draft. Both are drafts for the operator to read: nothing here
 * posts or changes the draft by itself.
 */

/** What Claude suggests the operator does with a draft, as the brief's one-line call. */
export const BRIEF_VERDICTS = ['post', 'post_unnamed', 'ask_first', 'skip'] as const
export type BriefVerdict = (typeof BRIEF_VERDICTS)[number]

/** The brief's call in words, with the sponsor's name where it says to leave it out. */
export function verdictLabel(verdict: BriefVerdict, sponsorName: string): string {
  switch (verdict) {
    case 'post':
      return 'Post it'
    case 'post_unnamed':
      return `Post it without naming ${sponsorName}`
    case 'ask_first':
      return 'Ask a question first'
    case 'skip':
      return 'Skip it'
  }
}

/** How many alternative replies a brief offers, and how many lines of guidance. */
export const BRIEF_COUNTS = { variants: { min: 2, max: 3 }, guidance: { min: 2, max: 4 } } as const

/** One alternative reply of a brief, with its label and what in it breaks a rule (empty when none: only then can it be used). */
export interface BriefVariant {
  label: string
  text: string
  problems: string[]
}

/** Which reply a brief recommends: the draft as written, or one of its variants by its place in the list. */
export type BriefPick = { kind: 'draft' } | { kind: 'variant'; index: number }

/** A brief as a reply keeps it: what Claude read of the thread, its call, the alternatives and what to mind before posting. */
export interface DraftBrief {
  /** The OP's post: what they ask and their situation, in two or three sentences. */
  summary: string
  /** What the comments already say, who answered what, and whether the question is solved; says so where none were read. */
  discussion: string
  /** What the community's rules allow, in plain words, and whether naming the sponsor is allowed here. */
  rules: string
  verdict: BriefVerdict
  /** Why, in one paragraph. */
  why: string
  variants: BriefVariant[]
  recommended: BriefPick
  /** Why that one. */
  recommendedWhy: string
  /** What to mind before posting, two to four short lines. */
  guidance: string[]
  /** The draft the brief read, as the editor held it. */
  draft: string
  at: number
}

/** The same draft, give or take spaces and line breaks: a variant the editor holds is in the draft. */
export function sameDraft(a: string, b: string): boolean {
  const flat = (text: string) => text.replace(/\s+/g, ' ').trim()
  return flat(a) === flat(b)
}

/**
 * Whether a brief is stale: it read another draft than the one in the
 * editor now, so its call and its recommendation may no longer hold. A
 * variant or a chat's draft put into the editor makes it stale too.
 */
export function briefStale(brief: Pick<DraftBrief, 'draft'>, draft: string): boolean {
  return !sameDraft(brief.draft, draft)
}

/**
 * How long an ask of the session (a brief or a chat message) counts as in
 * flight: the action that asked runs ten minutes at most, so one older than
 * that died without saying so, and the operator may ask again.
 */
export const ASK_IN_FLIGHT_MS = 10 * 60_000

/** Whether an ask made `at` may still be answered. */
export function askInFlight(at: number, now: number): boolean {
  return now - at < ASK_IN_FLIGHT_MS
}

/** How long an operator's message in a draft chat may be, and how many turns before it Claude reads. */
export const DRAFT_CHAT_LIMITS = { message: 2000, turnsRead: 12 } as const
