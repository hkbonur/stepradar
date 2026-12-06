import { SEGMENT_CHAT_LIMITS } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import { asksDeadline } from '../core/model'
import { savedSegmentsOf } from '../core/prospects'
import { failSegmentTurn, keepSegmentAnswer, segmentTurnsOf } from '../core/segmentChat'
import { proposalsOf, proposedSegmentOf } from '../core/segmentResearch'
import { requireWorkspace } from '../core/workspace'
import { failureOf, refusal } from '../lib/errors'
import { proposedSegmentValidator } from '../lib/validators'
import { prospectProvider } from '../providers/prospects'
import { siteProvider } from '../providers/site'

/**
 * The segment chat's answers (core/segmentChat.ts; ADR 0022): each operator
 * message is one ask of the session, with what a segment research reads (the
 * product, its website read again, the segments kept with what came of
 * each), the proposed segments that wait, and the turns before. What it
 * proposes is stored as proposed segments with the answer, and what the
 * operator asked it to drop is dropped; a turn that fails says why in place.
 */

/** A turn that waits, with what its ask reads: the product, the kept segments, the proposed ones, and the turns answered before it. */
export const turnContext = internalQuery({
  args: { turnId: v.id('segmentChatTurns') },
  handler: async (ctx, args) => {
    const turn = await ctx.db.get(args.turnId)
    if (turn === null) throw refusal('The chat was started over before Claude answered.')
    const workspace = await requireWorkspace(ctx)
    const { sponsorName, sponsorUrl, sponsorPitch, sponsorProfile } = workspace
    const turns = (await segmentTurnsOf(ctx, workspace._id))
      .filter((earlier) => earlier.askedAt < turn.askedAt)
      .flatMap((earlier) => (earlier.answer.kind === 'answered' ? [{ operator: earlier.message, claude: earlier.answer.message }] : []))
      .slice(-SEGMENT_CHAT_LIMITS.turnsRead)
    return {
      product: { sponsorName, sponsorUrl, sponsorPitch, profile: sponsorProfile },
      saved: await savedSegmentsOf(ctx, workspace._id),
      proposals: await proposalsOf(ctx, workspace._id),
      turns,
      message: turn.message,
    }
  },
})

/** Claude's answer to one operator message, asked of the session and kept on its turn with the segments it proposed, or why it could not be. */
export const answer = internalAction({
  args: { turnId: v.id('segmentChatTurns') },
  handler: async (ctx, args): Promise<void> => {
    const asksBy = asksDeadline(Date.now())
    try {
      const { product, saved, proposals, turns, message } = await ctx.runQuery(internal.internal.segmentChat.turnContext, args)
      const site = await siteProvider().read(product.sponsorUrl)
      const said = await prospectProvider(ctx, asksBy).chatAboutSegments({
        ...product,
        page: site.read ? site.text : null,
        saved,
        proposed: proposals.map(proposedSegmentOf),
        turns,
        message,
      })
      await ctx.runMutation(internal.internal.segmentChat.keep, {
        turnId: args.turnId,
        message: said.message,
        questions: said.questions,
        proposals: said.segments.map(({ segment, revises }) => ({
          segment,
          revises: revises === null ? null : (proposals[revises]?._id ?? null),
        })),
        drop: said.drop.flatMap((place) => proposals[place]?._id ?? []),
      })
    } catch (caught) {
      await ctx.runMutation(internal.internal.segmentChat.fail, { turnId: args.turnId, error: failureOf(caught).error })
    }
  },
})

/** Keeps an answer on its turn; one for a chat started over meanwhile is dropped with it. */
export const keep = internalMutation({
  args: {
    turnId: v.id('segmentChatTurns'),
    message: v.string(),
    questions: v.array(v.string()),
    proposals: v.array(v.object({ segment: proposedSegmentValidator, revises: v.union(v.id('segmentProposals'), v.null()) })),
    drop: v.array(v.id('segmentProposals')),
  },
  handler: async (ctx, args) => {
    const turn = await ctx.db.get(args.turnId)
    if (turn === null) return
    await keepSegmentAnswer(ctx, turn, args, Date.now())
  },
})

export const fail = internalMutation({
  args: { turnId: v.id('segmentChatTurns'), error: v.string() },
  handler: async (ctx, args) => {
    if ((await ctx.db.get(args.turnId)) === null) return
    await failSegmentTurn(ctx, args.turnId, args.error, Date.now())
  },
})
