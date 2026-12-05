import { SELF_PROMOTION_LABELS, SPONSOR_DIAL, communityLabel, namesSponsor, type Platform, type SelfPromotion } from '@stepradar/shared'

/**
 * The ground rules (docs/plan.md) a reply draft is checked against before it
 * waits for the operator; a draft that breaks one is written once more with
 * the problems named, then passed on with the reason. The code checks what
 * it can see: 1, a draft naming the sponsor says the affiliation line as
 * written; 3, never the sponsor in a community whose rules forbid
 * self-promotion; 4, the sponsor dial (shared `SPONSOR_DIAL`) caps the share of the week's posted
 * replies that name it. Rule 6, a full reply within the platform's length,
 * is shared `replyProblems`'s. Rule 2 (no borrowed experience) is about what
 * a draft means, so the writer's prompt carries it.
 */

/** How far back the sponsor dial counts the posted replies. */
export const DISCLOSURE_WINDOW_MS = 7 * 24 * 3_600_000

export interface DisclosureContext {
  platform: Platform
  sponsorName: string
  affiliationLine: string
  /** The thread's community, as the listener read its rules; null where it has none, or none was read. */
  community: { name: string; selfPromotion: SelfPromotion } | null
  /**
   * The account's replies posted within DISCLOSURE_WINDOW_MS, and how many of
   * them named the sponsor; a draft counts as posted from the moment it is
   * written, since the operator may post it.
   */
  week: { posted: number; named: number }
  /** The operator asked for this reply: the dial leaves it to them, the other rules hold. */
  operatorAsked: boolean
  /** The thread names the sponsor, so its author asked about it: the dial leaves that answer alone too (ADR 0007). */
  threadNamesSponsor: boolean
  /** The thread ranks on Google: its readers arrive later looking for a tool, so the dial leaves it alone too (ADR 0018). */
  ranked: boolean
}

/**
 * Whether a draft may name the sponsor here at all: the community does not
 * forbid it, and the operator asked, the thread names it, or the dial has
 * room.
 */
export function mayNameSponsor(context: DisclosureContext): boolean {
  if (context.community?.selfPromotion === 'forbidden') return false
  return dialSetAside(context) || dialHasRoom(context)
}

/** The dial counts only the replies that name the sponsor unasked, on a thread that does not rank on Google. */
function dialSetAside(context: DisclosureContext): boolean {
  return context.operatorAsked || context.threadNamesSponsor || context.ranked
}

/** One more reply naming the sponsor keeps the week's share within the dial. */
function dialHasRoom(context: DisclosureContext): boolean {
  return (context.week.named + 1) / (context.week.posted + 1) <= SPONSOR_DIAL
}

/**
 * Whether a draft may name the sponsor here, and why, in words the brief and
 * the draft chat read and say to the operator (`mayNameSponsor`).
 */
export function sponsorPolicy(context: DisclosureContext): { allowed: boolean; why: string } {
  const { sponsorName, community } = context
  const where = community === null ? null : communityLabel(context.platform, community.name)
  if (community?.selfPromotion === 'forbidden')
    return { allowed: false, why: `${where} says no self-promotion, so a reply here never names ${sponsorName}.` }
  if (!mayNameSponsor(context)) {
    const { named, posted } = context.week
    return {
      allowed: false,
      why: `${named} of the ${posted} replies this week named ${sponsorName}, and the dial allows ${Math.round(SPONSOR_DIAL * 100)}% unasked.`,
    }
  }
  const said = `a reply that names ${sponsorName} says "${context.affiliationLine}" as written.`
  if (community === null || where === null) return { allowed: true, why: `No rules were read for this thread's community; ${said}` }
  const rules = community.selfPromotion === 'allowed' ? 'allow self-promotion' : 'say nothing on self-promotion'
  return { allowed: true, why: `${where}'s rules ${rules}; ${said}` }
}

/** What in a draft breaks the ground rules, in the words the writer is asked again with and the operator reads. */
export function disclosureProblems(text: string, context: DisclosureContext): string[] {
  if (!namesSponsor(text, context.sponsorName)) return []
  const problems = affiliationProblems(text, 'reply', context)
  if (context.community?.selfPromotion === 'forbidden') {
    const where = communityLabel(context.platform, context.community.name)
    problems.push(`Leave ${context.sponsorName} out: ${where} says ${SELF_PROMOTION_LABELS.forbidden.toLowerCase()}.`)
  } else if (!dialSetAside(context) && !dialHasRoom(context)) {
    problems.push(
      `Leave ${context.sponsorName} out: ${context.week.named} of the ${context.week.posted} replies this week, posted or waiting for you, named it, and the dial allows ${Math.round(SPONSOR_DIAL * 100)}%.`
    )
  }
  return problems
}

/**
 * Who a message to one person comes from (ADR 0016): an account, which
 * says its affiliation line as written; or the operator themselves (a
 * backlink's site, a switcher found with no account), who says in their own
 * words that they build the sponsor.
 */
export type MessageSender = { kind: 'account'; affiliationLine: string } | { kind: 'founder' }

/**
 * A message to a switcher or a backlink's site is about the sponsor, so it
 * names it, and says who builds it (rule 1): the account's affiliation line
 * as written, or the operator saying they build it.
 */
export function messageDisclosureProblems(text: string, context: { sponsorName: string; sender: MessageSender }): string[] {
  const { sponsorName, sender } = context
  if (!namesSponsor(text, sponsorName)) return [`Name ${sponsorName}: the message is about it.`]
  switch (sender.kind) {
    case 'account':
      return affiliationProblems(text, 'message', { sponsorName, affiliationLine: sender.affiliationLine })
    case 'founder':
      return saysTheyBuild(text, sponsorName)
        ? []
        : [`Say you build ${sponsorName} ("I'm building ${sponsorName}"): never write as a reviewer, a customer or someone who found it.`]
  }
}

/** Whether the text says, in a sentence naming the sponsor, that the writer builds it ("I'm building X", "X, a tool I built"). */
function saysTheyBuild(text: string, sponsorName: string): boolean {
  const name = sponsorName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (name === '') return false
  const near = '[^.!?\\n]{0,60}?'
  const builds = String.raw`(?:i['’]?m|i am|we['’]?re|we are|i['’]?ve been|we['’]?ve been)\s+(?:building|making|working on|developing|the (?:founder|maker|team|people|person) (?:of|behind))\b`
  const built = String.raw`(?:i|we)\s+(?:built|build|make|made|founded|run|created|develop(?:ed)?)\b`
  return [`\\b${builds}${near}\\b${name}\\b`, `\\b${built}${near}\\b${name}\\b`, `\\b${name}\\b${near}\\b${built}`].some((pattern) =>
    new RegExp(pattern, 'i').test(text)
  )
}

/**
 * Rule 1: a draft that names the sponsor says the affiliation line as
 * written. Saving an account checks its line (core `assertAffiliation`); an
 * empty one would let every draft through, so it is a bug.
 */
function affiliationProblems(text: string, what: 'reply' | 'message', context: { sponsorName: string; affiliationLine: string }): string[] {
  const line = context.affiliationLine.trim()
  if (line === '') throw new Error('the account has no affiliation line')
  return text.includes(line) ? [] : [`A ${what} that names ${context.sponsorName} says "${line}" as written.`]
}
