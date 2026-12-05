import {
  sponsorProductProblems,
  sponsorProfileProblems,
  tidySponsorProfile,
  type ProfileProposal,
  type SponsorFields,
  type SponsorProblem,
  type SponsorProduct,
  STEPRADAR_PROTOCOL,
  WRITING_GUIDE_KINDS,
  writingGuideFor,
  writingGuideProblem,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { action, mutation, query } from '../_generated/server'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { sponsorProfileValidator, writingGuideKindValidator } from '../lib/validators'
import { llmProvider } from '../providers/llm'
import { asksDeadline } from '../core/model'
import { siteProvider } from '../providers/site'

/**
 * The operator's workspace: the product the accounts answer for. One
 * workspace today; the studio's first-run setup creates it.
 */

const productArgs = {
  sponsorName: v.string(),
  sponsorUrl: v.string(),
  sponsorPitch: v.string(),
}

const sponsorArgs = { ...productArgs, sponsorProfile: sponsorProfileValidator }

/** The workspace; null before the first-run setup made it. */
export const get = query({
  args: {},
  handler: async (ctx) => ctx.db.query('workspaces').first(),
})

/** The first-run setup: the product, and the timezone of the operator's computer, which the reply budget counts in. */
export const create = mutation({
  args: { ...sponsorArgs, timezone: v.string() },
  handler: async (ctx, args) => {
    if (await ctx.db.query('workspaces').first()) throw refusal('Your product is already set up. Change it in Settings.')
    const { timezone, ...sponsor } = args
    const fields = checked(sponsor)
    return ctx.db.insert('workspaces', { ...fields, timezone: checkedTimezone(timezone) })
  },
})

/** The studio's browser reports another timezone than the workspace's: the operator's computer moved, and the reply budget follows it. */
export const setTimezone = mutation({
  args: { timezone: v.string() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, { timezone: checkedTimezone(args.timezone) })
  },
})

export const update = mutation({
  args: sponsorArgs,
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, checked(args))
  },
})

/**
 * The writer's proposal for the sponsor's profile, from the product as the
 * form has it and its website, read once. Nothing is stored: the operator
 * edits the proposal and saves the product. The setup asks before a
 * workspace exists, so the product comes as arguments.
 */
export const proposeProfile = action({
  args: productArgs,
  handler: async (ctx, args): Promise<ProfileProposal> => {
    const llm = llmProvider(ctx, asksDeadline(Date.now()))
    const product = checkedProduct(args)
    const site = await siteProvider().read(product.sponsorUrl)
    const profile = await llm.proposeProfile({ ...product, page: site.read ? site.text : null })
    return { profile, site: site.read ? { read: true } : site }
  },
})

/** The product's fields, trimmed and its profile tidied, refused with the shared words the studio already showed. */
function checked(args: SponsorFields): SponsorFields {
  const product = checkedProduct(args)
  refuseFirst(sponsorProfileProblems(args.sponsorProfile, product.sponsorName))
  return { ...product, sponsorProfile: tidySponsorProfile(args.sponsorProfile) }
}

/** What the product is, trimmed: all a profile is proposed from. */
function checkedProduct(args: SponsorProduct): SponsorProduct {
  refuseFirst(sponsorProductProblems(args))
  return { sponsorName: args.sponsorName.trim(), sponsorUrl: args.sponsorUrl.trim(), sponsorPitch: args.sponsorPitch.trim() }
}

/**
 * An IANA timezone the runtime knows, as a browser reports it. One it does
 * not know is refused in words the setup shows: an older runtime can lack a
 * zone the operator's browser reports.
 */
function checkedTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone })
  } catch {
    throw refusal(`${timezone} is no timezone Stepradar knows, so the reply budget cannot count from its midnight.`)
  }
  return timezone
}

function refuseFirst([problem]: SponsorProblem[]): void {
  if (problem !== undefined) throw refusal(problem.message)
}

/** The protocol this backend speaks (shared `STEPRADAR_PROTOCOL`): the studio and the plugin refuse one that speaks another. */
export const protocol = query({
  args: {},
  handler: async (): Promise<number> => STEPRADAR_PROTOCOL,
})

/**
 * The writing guides as the Settings page shows them (ADR 0016): for each
 * kind of draft, the guide the writer reads, and whether it is the
 * operator's own or Stepradar's.
 */
export const writingGuides = query({
  args: {},
  handler: async (ctx) => {
    const workspace = await requireWorkspace(ctx)
    return WRITING_GUIDE_KINDS.map((kind) => ({
      kind,
      text: writingGuideFor(workspace.writingGuides, kind),
      own: workspace.writingGuides?.[kind] !== undefined,
    }))
  },
})

/** The operator's own guide for a kind of draft, in place of Stepradar's or their earlier one. */
export const saveWritingGuide = mutation({
  args: { kind: writingGuideKindValidator, text: v.string() },
  handler: async (ctx, args) => {
    const problem = writingGuideProblem(args.text)
    if (problem !== null) throw refusal(problem)
    const workspace = await requireWorkspace(ctx)
    await ctx.db.patch(workspace._id, { writingGuides: { ...workspace.writingGuides, [args.kind]: args.text.trim() } })
  },
})

/** Back to Stepradar's guide for a kind of draft: the operator's own is gone. */
export const resetWritingGuide = mutation({
  args: { kind: writingGuideKindValidator },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    const { [args.kind]: _gone, ...rest } = workspace.writingGuides ?? {}
    await ctx.db.patch(workspace._id, { writingGuides: rest })
  },
})
