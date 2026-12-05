import {
  answerOfferProblems,
  backlinkMessageProblems,
  budgetSpentWords,
  messageAsSent,
  nextMessageAt,
  programParagraph,
  tooLikeEarlier,
  writingTells,
  writtenCold,
  type BacklinkMessagePurpose,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { accountBriefOf } from '../core/accounts'
import { backlinkOf, draftedTimes } from '../core/backlinkList'
import { purposeFor, siteAnswerText, storeBacklinkMessage, storeSiteAnswer } from '../core/backlinkOutreach'
import { answerDisclosureProblems, messageDisclosureProblems } from '../core/disclosure'
import { writerMemory } from '../core/memory'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { backlinkMessagePurposeValidator, siteAnswerKindValidator } from '../lib/validators'
import { classifierProvider } from '../providers/classifier'
import { llmProvider } from '../providers/llm'
import type { BacklinkMessageBrief } from '../providers/llm/types'
import { draftChecked } from './drafting'

/**
 * The messages to a backlink's site (ADR 0014, decisions 5 and 8, and the
 * operator's answers of 2026-12-05), each drafted only when the operator
 * asks, in the account they pick: the first, the one follow-up, asking back
 * what a page lost, and an answer to what the site wrote. One path for all:
 * the writer's draft is checked by code (links, length, the affiliation
 * line, any offer of money or a link in return, and for a first message how
 * alike it is to earlier ones), then read by the judge as the site's
 * editor; a miss goes back to the writer once with what to fix, and a
 * second miss is refused with it. Code adds the affiliate program where the
 * message offers it, and the line that lets the site say no to a message
 * written cold. Those count in the weekly budget; an answer does not.
 */
export async function draftBacklinkMessage(
  ctx: ActionCtx,
  args: { backlinkId: Id<'backlinks'>; accountId: Id<'accounts'>; purpose: BacklinkMessagePurpose },
  asksBy: number
): Promise<string> {
  const { brief, earlier } = await ctx.runQuery(internal.internal.backlinkMessage.messageBrief, { ...args, now: Date.now() })
  const llm = llmProvider(ctx, asksBy)
  const links = { sponsorUrl: brief.sponsorUrl, signupUrl: brief.affiliateProgram?.url ?? null }
  const program = programParagraph(brief.sponsorName, brief.affiliateProgram)
  const { purpose } = brief
  // The program goes with a first message, and in place of the money an answer was asked for.
  const offers = purpose.kind === 'first' || (purpose.kind === 'answer' && purpose.siteAnswer.kind === 'wants_payment')
  const carried = [brief.affiliationLine, program ?? '']
  const check = {
    problemsOf: (text: string) => [
      ...backlinkMessageProblems(text, links),
      ...answerOfferProblems(text),
      ...(purpose.kind === 'answer' ? answerDisclosureProblems(text, brief) : messageDisclosureProblems(text, brief)),
      ...(purpose.kind === 'first' && tooLikeEarlier(text, earlier, carried)
        ? ['It is too close to a message written to another site: write this one for this page alone.']
        : []),
    ],
    tellsOf: (text: string) => writingTells(text, [brief.affiliationLine]),
  }
  // One draft, written and checked by code, then read by the judge.
  const judgedDraft = async (problems: string[]) => {
    const written = await draftChecked((next: BacklinkMessageBrief) => llm.writeBacklinkMessage(next), { ...brief, problems }, check)
    if (written.problems.length > 0)
      throw refusal(`The writer could not draft a message that keeps the rules: ${written.problems.join(' ')}`)
    const judged = await llm.judgeBacklinkMessage({
      page: brief.page,
      purpose,
      sponsorName: brief.sponsorName,
      affiliateProgram: offers ? brief.affiliateProgram : null,
      draft: written.draft,
    })
    return { draft: written.draft, ...judged }
  }
  const first = await judgedDraft([])
  const last = first.passes ? first : await judgedDraft([first.fix])
  if (!last.passes) throw refusal(`The judge did not pass the message, read as the site’s editor: ${last.fix}`)
  const text = messageAsSent(last.draft, offers ? program : null, writtenCold(args.purpose))
  await ctx.runMutation(internal.internal.backlinkMessage.storeMessage, { ...args, text })
  return text
}

/**
 * What the writer reads, and the first messages already written to other
 * sites. Refused where the purpose does not belong (core `purposeFor`), past
 * the weekly budget for a message written cold, and for an account that is
 * gone.
 */
export const messageBrief = internalQuery({
  args: { backlinkId: v.id('backlinks'), accountId: v.id('accounts'), purpose: backlinkMessagePurposeValidator, now: v.number() },
  handler: async (ctx, args): Promise<{ brief: BacklinkMessageBrief; earlier: string[] }> => {
    const backlink = await backlinkOf(ctx, args.backlinkId)
    const purpose = purposeFor(backlink, args.purpose, args.now)
    const rows = await ctx.db.query('backlinks').collect()
    if (writtenCold(args.purpose)) {
      const next = nextMessageAt(draftedTimes(rows, { backlinkId: backlink._id, purpose: args.purpose }), args.now)
      if (next !== null) throw refusal(budgetSpentWords(next))
    }
    const account = await ctx.db.get(args.accountId)
    if (account === null) throw refusal('That account is gone: pick another.')
    const workspace = await requireWorkspace(ctx)
    return {
      brief: {
        account: accountBriefOf(account),
        page: {
          url: backlink.url,
          title: backlink.title,
          kind: backlink.kind,
          readers: backlink.why,
          where: backlink.where,
          competitorsNamed: backlink.competitorsNamed,
          earnsCommissions: backlink.earnsCommissions,
        },
        sponsorName: workspace.sponsorName,
        sponsorUrl: workspace.sponsorUrl,
        sponsorPitch: workspace.sponsorPitch,
        affiliationLine: account.affiliationLine,
        affiliateProgram: workspace.affiliateProgram ?? null,
        memory: await writerMemory(ctx, account._id),
        purpose,
        problems: [],
      },
      earlier: rows.flatMap((row) => (row._id === backlink._id || row.message === undefined ? [] : [row.message.text])),
    }
  },
})

/** Keeps the drafted message where its purpose keeps it, in place of an earlier one, with the account it is in. */
export const storeMessage = internalMutation({
  args: { backlinkId: v.id('backlinks'), accountId: v.id('accounts'), purpose: backlinkMessagePurposeValidator, text: v.string() },
  handler: async (ctx, args) =>
    storeBacklinkMessage(ctx, args.backlinkId, args.purpose, { text: args.text, accountId: args.accountId, draftedAt: Date.now() }),
})

/** What the session reads a site answer against: the page and the sponsor, with the pasted text checked. */
export const siteAnswerBrief = internalQuery({
  args: { backlinkId: v.id('backlinks'), text: v.string() },
  handler: async (ctx, args) => {
    const backlink = await backlinkOf(ctx, args.backlinkId)
    const text = siteAnswerText(backlink, args.text)
    const workspace = await requireWorkspace(ctx)
    return { sponsorName: workspace.sponsorName, page: { url: backlink.url, title: backlink.title }, text }
  },
})

export const keepSiteAnswer = internalMutation({
  args: { backlinkId: v.id('backlinks'), text: v.string(), kind: siteAnswerKindValidator, summary: v.string() },
  handler: async (ctx, args) =>
    storeSiteAnswer(ctx, args.backlinkId, { text: args.text, kind: args.kind, summary: args.summary, at: Date.now() }),
})

/** Reads what a site wrote back, as the operator pasted it, and keeps it with what the session read it as. */
export async function readSiteAnswer(ctx: ActionCtx, backlinkId: Id<'backlinks'>, text: string, asksBy: number) {
  const brief = await ctx.runQuery(internal.internal.backlinkMessage.siteAnswerBrief, { backlinkId, text })
  const read = await classifierProvider(ctx, asksBy).readSiteAnswer(brief)
  await ctx.runMutation(internal.internal.backlinkMessage.keepSiteAnswer, { backlinkId, text: brief.text, ...read })
  return read
}
