import {
  PROSPECT_MESSAGES_PER_WEEK,
  backlinkMessageProblems,
  budgetSpentWords,
  closingProblems,
  paragraphsFromGuide,
  subjectProblems,
  tooLikeEarlier,
  writingGuideFor,
  writingTells,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { messageDisclosureProblems } from '../core/disclosure'
import { nextProspectMessageAt, prospectOf, segmentBriefOf, segmentOf } from '../core/prospects'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { backlinkReaders } from '../providers/backlinks'
import { prospectProvider, type ProspectMessageBrief, type ProspectMessageDraft } from '../providers/prospects'
import { pageText } from '../providers/site/http'
import { draftChecked } from './drafting'

/**
 * The one email to a prospect (ADR 0020, decisions 6 and 8), drafted only
 * when the operator asks, as the operator themselves, after their writing
 * guide for messages to prospects, in the segment's language. The
 * organization's page is read again first; code checks the subject, the
 * length, the links and how alike it is to earlier ones, and in English
 * the disclosure, the closing and the writing tells; the judge reads it as
 * the person it goes to; a miss goes back to the writer once with the fix,
 * and a second is refused with it.
 */
export async function draftProspectMessage(ctx: ActionCtx, prospectId: Id<'prospects'>, asksBy: number): Promise<string> {
  const {
    brief: unread,
    earlier,
    english,
  } = await ctx.runQuery(internal.internal.prospectMessage.messageBrief, {
    prospectId,
    now: Date.now(),
  })
  const brief: ProspectMessageBrief = {
    ...unread,
    organization: { ...unread.organization, pageText: await pageTextNow(unread.organization.url) },
    problems: [],
  }
  const provider = prospectProvider(ctx, asksBy)
  const { sponsorName } = brief
  const check = {
    problemsOf: (draft: ProspectMessageDraft) => [
      ...subjectProblems(draft.subject),
      ...backlinkMessageProblems(draft.text, brief.sponsorUrl, { kind: 'none' }),
      ...(english ? messageDisclosureProblems(draft.text, { sponsorName, sender: { kind: 'founder' } }) : []),
      ...(english ? closingProblems(draft.text) : []),
      ...(tooLikeEarlier(draft.text, earlier, paragraphsFromGuide(draft.text, brief.guide))
        ? ['It is too close to an email written to another organization: write this one for them alone.']
        : []),
    ],
    tellsOf: (draft: ProspectMessageDraft) => (english ? writingTells(draft.text, []) : []),
  }
  const judgedDraft = async (problems: string[]) => {
    const written = await draftChecked((next: ProspectMessageBrief) => provider.writeMessage(next), { ...brief, problems }, check)
    if (written.problems.length > 0)
      throw refusal(`The writer could not draft an email that keeps the rules: ${written.problems.join(' ')}`)
    const judged = await provider.judgeMessage({ brief, draft: written.draft })
    return { draft: written.draft, ...judged }
  }
  const first = await judgedDraft([])
  const last = first.passes ? first : await judgedDraft([first.fix])
  if (!last.passes) throw refusal(`The judge did not pass the email, read as the person it goes to: ${last.fix}`)
  await ctx.runMutation(internal.internal.prospectMessage.storeMessage, { prospectId, text: last.draft.text, subject: last.draft.subject })
  return last.draft.text
}

/** The organization's page as a visitor reads it now; refused when it cannot be read, since the email speaks of what it says. */
async function pageTextNow(url: string): Promise<string> {
  const read = await backlinkReaders().readPage(url)
  switch (read.kind) {
    case 'read':
      return pageText(read.html)
    case 'not_now':
      throw refusal(
        `The organization’s page could not be read just now (${read.why}), and the email speaks of what it says: try again in a while.`
      )
    case 'unreadable':
      throw refusal(`The organization’s page can no longer be read (${read.why}): write to them yourself, or let them go.`)
  }
}

/**
 * What the writer reads before the page, the emails already written to
 * other prospects, and whether the segment writes in English (where code's
 * checks of wording hold). Refused for a prospect no longer new, and past
 * the weekly budget.
 */
export const messageBrief = internalQuery({
  args: { prospectId: v.id('prospects'), now: v.number() },
  handler: async (
    ctx,
    args
  ): Promise<{
    brief: Omit<ProspectMessageBrief, 'problems' | 'organization'> & {
      organization: Omit<ProspectMessageBrief['organization'], 'pageText'>
    }
    earlier: string[]
    english: boolean
  }> => {
    const prospect = await prospectOf(ctx, args.prospectId)
    if (prospect.status.kind !== 'new') throw refusal('This prospect was written to or let go: one email a year.')
    const rows = await ctx.db.query('prospects').collect()
    const next = nextProspectMessageAt(rows, args.now, prospect._id)
    if (next !== null) throw refusal(budgetSpentWords(next, PROSPECT_MESSAGES_PER_WEEK))
    const workspace = await requireWorkspace(ctx)
    const segment = await segmentOf(ctx, prospect.segmentId)
    const { contact } = prospect
    return {
      brief: {
        organization: { name: prospect.name, does: prospect.does, why: prospect.why, url: prospect.url },
        person: contact.kind === 'person' ? { name: contact.name, role: contact.role } : null,
        segment: segmentBriefOf(segment),
        sponsorName: workspace.sponsorName,
        sponsorUrl: workspace.sponsorUrl,
        sponsorPitch: workspace.sponsorPitch,
        guide: writingGuideFor(workspace.writingGuides, 'prospect_message'),
      },
      earlier: rows.flatMap((row) => (row._id === prospect._id || row.message === undefined ? [] : [row.message.text])),
      english: segment.language === 'en',
    }
  },
})

/** Keeps the drafted email on the prospect, in place of an earlier draft. */
export const storeMessage = internalMutation({
  args: { prospectId: v.id('prospects'), text: v.string(), subject: v.string() },
  handler: async (ctx, args) => {
    await prospectOf(ctx, args.prospectId)
    await ctx.db.patch(args.prospectId, { message: { text: args.text, subject: args.subject, draftedAt: Date.now() } })
  },
})
