import { backlinkMessageProblems, messageAsSent, nextMessageAt, programParagraph, tooLikeEarlier, writingTells } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { accountBriefOf } from '../core/accounts'
import { backlinkOf, draftedTimes } from '../core/backlinkList'
import { messageDisclosureProblems } from '../core/disclosure'
import { writerMemory } from '../core/memory'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { llmProvider } from '../providers/llm'
import type { BacklinkMessageBrief } from '../providers/llm/types'
import { draftChecked } from './drafting'

/**
 * A message to a backlink's site (ADR 0014, decisions 5 and 8), drafted
 * only when the operator asks, in the account they pick, within the weekly
 * budget. The writer's draft is checked by code (links, length, the
 * affiliation line, how alike it is to earlier messages), then read by the
 * judge as the site's editor; a miss goes back to the writer once with what
 * to fix, and a second miss is refused with it. Code adds the affiliate
 * program as stored, then the line that lets the site say no.
 */
export async function draftBacklinkMessage(
  ctx: ActionCtx,
  args: { backlinkId: Id<'backlinks'>; accountId: Id<'accounts'> },
  asksBy: number
): Promise<string> {
  const { brief, earlier } = await ctx.runQuery(internal.internal.backlinkMessage.messageBrief, { ...args, now: Date.now() })
  const llm = llmProvider(ctx, asksBy)
  const links = { sponsorUrl: brief.sponsorUrl, signupUrl: brief.affiliateProgram?.url ?? null }
  const program = programParagraph(brief.sponsorName, brief.affiliateProgram)
  const carried = [brief.affiliationLine, program ?? '']
  const check = {
    problemsOf: (text: string) => [
      ...backlinkMessageProblems(text, links),
      ...messageDisclosureProblems(text, brief),
      ...(tooLikeEarlier(text, earlier, carried)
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
      sponsorName: brief.sponsorName,
      affiliateProgram: brief.affiliateProgram,
      draft: written.draft,
    })
    return { draft: written.draft, ...judged }
  }
  const first = await judgedDraft([])
  const last = first.passes ? first : await judgedDraft([first.fix])
  if (!last.passes) throw refusal(`The judge did not pass the message, read as the site’s editor: ${last.fix}`)
  const text = messageAsSent(last.draft, program)
  await ctx.runMutation(internal.internal.backlinkMessage.storeMessage, { ...args, text })
  return text
}

/**
 * What the writer reads, and the messages already written to other sites.
 * Refused once the backlink is no longer new, for a directory the operator
 * submits to, past the weekly budget, and for an account that is gone.
 */
export const messageBrief = internalQuery({
  args: { backlinkId: v.id('backlinks'), accountId: v.id('accounts'), now: v.number() },
  handler: async (ctx, args): Promise<{ brief: BacklinkMessageBrief; earlier: string[] }> => {
    const backlink = await backlinkOf(ctx, args.backlinkId)
    if (backlink.status.kind !== 'new') throw refusal('A message is drafted only for a new backlink.')
    if (backlink.selfServe) throw refusal('Anyone can add a listing to this directory: submit your product there, then mark it submitted.')
    const rows = await ctx.db.query('backlinks').collect()
    const others = rows.filter((row) => row._id !== backlink._id)
    const next = nextMessageAt(draftedTimes(others), args.now)
    if (next !== null)
      throw refusal(
        `Five messages were drafted in the last seven days: the next can be drafted on ${new Date(next).toISOString().slice(0, 10)}.`
      )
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
        problems: [],
      },
      earlier: others.flatMap((row) => (row.message === undefined ? [] : [row.message.text])),
    }
  },
})

/** Keeps the drafted message on the backlink, in place of an earlier one, with the account it is in. */
export const storeMessage = internalMutation({
  args: { backlinkId: v.id('backlinks'), accountId: v.id('accounts'), text: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.backlinkId, { message: { text: args.text, accountId: args.accountId, draftedAt: Date.now() } })
  },
})
