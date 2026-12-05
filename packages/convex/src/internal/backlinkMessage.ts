import {
  answerOfferProblems,
  backlinkMessageProblems,
  budgetSpentWords,
  closingProblems,
  messageAsSent,
  nextMessageAt,
  paragraphsFromGuide,
  programParagraph,
  startsThread,
  subjectProblems,
  tooLikeEarlier,
  writingGuideFor,
  writingTells,
  writtenCold,
  type AffiliateMention,
  type BacklinkMessagePurpose,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { backlinkOf, draftedTimes } from '../core/backlinkList'
import { purposeFor, siteAnswerText, storeBacklinkMessage, storeSiteAnswer } from '../core/backlinkOutreach'
import { messageDisclosureProblems } from '../core/disclosure'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { backlinkMessagePurposeValidator, siteAnswerKindValidator } from '../lib/validators'
import { backlinkReaders } from '../providers/backlinks'
import { classifierProvider } from '../providers/classifier'
import { llmProvider } from '../providers/llm'
import type {
  BacklinkMessageBrief,
  BacklinkMessageDraft,
  BacklinkMessagePurposeBrief,
  UnreadBacklinkMessageBrief,
} from '../providers/llm/types'
import { pageText } from '../providers/site/http'
import { draftChecked } from './drafting'

/**
 * The messages to a backlink's site (ADR 0014, decisions 5 and 8; ADR 0016),
 * each drafted only when the operator asks, as the operator themselves,
 * after their writing guide: the first, the one follow-up, asking back what
 * a page lost, and an answer to what the site wrote. One path for all: a
 * message that speaks of the page reads it first, as any visitor does; the
 * writer's draft is checked by code (subject, links, length, disclosure,
 * the affiliate line, the closing that lets the site say no, any offer of
 * money or a link in return, and for a first message how alike it is to
 * earlier ones), then read by the judge as the site's editor; a miss goes
 * back to the writer once with what to fix, and a second miss is refused
 * with it. Code adds the affiliate program's terms only to an answer to a
 * site that asked for money. Messages written cold count in the weekly
 * budget; an answer does not.
 */
export async function draftBacklinkMessage(
  ctx: ActionCtx,
  args: { backlinkId: Id<'backlinks'>; purpose: BacklinkMessagePurpose },
  asksBy: number
): Promise<string> {
  const { brief: unread, earlier } = await ctx.runQuery(internal.internal.backlinkMessage.messageBrief, { ...args, now: Date.now() })
  const brief: BacklinkMessageBrief = { ...unread, purpose: await withPageText(unread.purpose, unread.page.url), problems: [] }
  const llm = llmProvider(ctx, asksBy)
  const { purpose, affiliateProgram, sponsorName } = brief
  // A first message names the program with its link; an answer to a site that asked for money gets its terms from code.
  const affiliate: AffiliateMention =
    purpose.kind === 'first' && affiliateProgram !== null ? { kind: 'mention', signupUrl: affiliateProgram.url } : { kind: 'none' }
  const terms =
    purpose.kind === 'answer' && purpose.siteAnswer.kind === 'wants_payment' ? programParagraph(sponsorName, affiliateProgram) : null
  const check = {
    problemsOf: (draft: BacklinkMessageDraft) => [
      ...(startsThread(purpose.kind) ? subjectProblems(draft.subject ?? '') : []),
      ...backlinkMessageProblems(draft.text, brief.sponsorUrl, affiliate),
      ...answerOfferProblems(draft.text),
      ...(purpose.kind === 'answer' ? [] : messageDisclosureProblems(draft.text, { sponsorName, sender: { kind: 'founder' } })),
      ...(writtenCold(purpose.kind) ? closingProblems(draft.text) : []),
      ...(purpose.kind === 'first' &&
      tooLikeEarlier(draft.text, earlier, [affiliateProgram?.url ?? '', ...paragraphsFromGuide(draft.text, brief.guide)])
        ? ['It is too close to a message written to another site: write this one for this page alone.']
        : []),
    ],
    tellsOf: (draft: BacklinkMessageDraft) => writingTells(draft.text, []),
  }
  // One draft, written and checked by code, then read by the judge.
  const judgedDraft = async (problems: string[]) => {
    const written = await draftChecked((next: BacklinkMessageBrief) => llm.writeBacklinkMessage(next), { ...brief, problems }, check)
    if (written.problems.length > 0)
      throw refusal(`The writer could not draft a message that keeps the rules: ${written.problems.join(' ')}`)
    const judged = await llm.judgeBacklinkMessage({
      page: brief.page,
      purpose,
      sponsorName,
      offersProgram: affiliate.kind === 'mention' || terms !== null,
      guide: brief.guide,
      draft: written.draft,
    })
    return { draft: written.draft, ...judged }
  }
  const first = await judgedDraft([])
  const last = first.passes ? first : await judgedDraft([first.fix])
  if (!last.passes) throw refusal(`The judge did not pass the message, read as the site’s editor: ${last.fix}`)
  const text = messageAsSent(last.draft.text, terms)
  await ctx.runMutation(internal.internal.backlinkMessage.storeMessage, {
    ...args,
    text,
    ...(last.draft.subject === null ? {} : { subject: last.draft.subject }),
  })
  return text
}

/** The purpose with the page's text, read now, where the message speaks of the page: a first message, asking back. */
async function withPageText(purpose: UnreadBacklinkMessageBrief['purpose'], url: string): Promise<BacklinkMessagePurposeBrief> {
  switch (purpose.kind) {
    case 'first':
    case 'ask_back':
      return { ...purpose, pageText: await pageTextNow(url) }
    case 'follow_up':
    case 'answer':
      return purpose
  }
}

/** The page's text as a visitor reads it now; refused when it cannot be read, since the message speaks of what it says. */
async function pageTextNow(url: string): Promise<string> {
  const read = await backlinkReaders().readPage(url)
  switch (read.kind) {
    case 'read':
      return pageText(read.html)
    case 'not_now':
      throw refusal(`The page could not be read just now (${read.why}), and the message speaks of what it says: try again in a while.`)
    case 'unreadable':
      throw refusal(
        `The page can no longer be read (${read.why}), and the message speaks of what it says: write to the site yourself, or let it go.`
      )
  }
}

/**
 * What the writer reads, before the page, and the first messages already
 * written to other sites. Refused where the purpose does not belong (core
 * `purposeFor`), and past the weekly budget for a message written cold.
 */
export const messageBrief = internalQuery({
  args: { backlinkId: v.id('backlinks'), purpose: backlinkMessagePurposeValidator, now: v.number() },
  handler: async (ctx, args): Promise<{ brief: UnreadBacklinkMessageBrief; earlier: string[] }> => {
    const backlink = await backlinkOf(ctx, args.backlinkId)
    const purpose = purposeFor(backlink, args.purpose, args.now)
    const rows = await ctx.db.query('backlinks').collect()
    if (writtenCold(args.purpose)) {
      const next = nextMessageAt(draftedTimes(rows, { backlinkId: backlink._id, purpose: args.purpose }), args.now)
      if (next !== null) throw refusal(budgetSpentWords(next))
    }
    const workspace = await requireWorkspace(ctx)
    return {
      brief: {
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
        affiliateProgram: workspace.affiliateProgram ?? null,
        guide: writingGuideFor(workspace.writingGuides, args.purpose === 'answer' ? 'site_answer' : 'backlink_request'),
        purpose,
      },
      earlier: rows.flatMap((row) => (row._id === backlink._id || row.message === undefined ? [] : [row.message.text])),
    }
  },
})

/** Keeps the drafted message where its purpose keeps it, in place of an earlier one, with its subject where it starts a thread. */
export const storeMessage = internalMutation({
  args: { backlinkId: v.id('backlinks'), purpose: backlinkMessagePurposeValidator, text: v.string(), subject: v.optional(v.string()) },
  handler: async (ctx, args) =>
    storeBacklinkMessage(ctx, args.backlinkId, args.purpose, {
      text: args.text,
      ...(args.subject === undefined ? {} : { subject: args.subject }),
      draftedAt: Date.now(),
    }),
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
