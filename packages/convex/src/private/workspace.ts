import {
  isWebUrl,
  sponsorProductProblems,
  sponsorProfileProblems,
  tidySponsorProfile,
  type ProfileProposal,
  type SponsorFields,
  type SponsorProblem,
  type SponsorProduct,
  STEPRADAR_PROTOCOL,
} from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { action, mutation, query } from '../_generated/server'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { sponsorProfileValidator } from '../lib/validators'
import { llmProvider } from '../providers/llm'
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

/** The first-run setup: the product, and the studio's own origin a platform's consent page sends the operator back to. */
export const create = mutation({
  args: { ...sponsorArgs, appUrl: v.string() },
  handler: async (ctx, args) => {
    if (await ctx.db.query('workspaces').first()) throw refusal('Your product is already set up. Change it on the Providers page.')
    const fields = checked(args)
    return ctx.db.insert('workspaces', {
      name: fields.sponsorName,
      ...fields,
      appUrl: appUrlOf(args.appUrl),
      // A new install answers on the operator's Claude session (ADR 0009, decision 2); the Providers page switches it.
      languageModel: 'session',
    })
  },
})

export const update = mutation({
  args: { ...sponsorArgs, appUrl: v.string() },
  handler: async (ctx, args) => {
    const workspace = await requireWorkspace(ctx)
    const fields = checked(args)
    await ctx.db.patch(workspace._id, { ...fields, appUrl: appUrlOf(args.appUrl) })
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
    const product = checkedProduct(args)
    const keys = await ctx.runQuery(internal.internal.keys.stored, {})
    const site = await siteProvider().read(product.sponsorUrl)
    const profile = await llmProvider(ctx, keys).proposeProfile({ ...product, page: site.read ? site.text : null })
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

function refuseFirst([problem]: SponsorProblem[]): void {
  if (problem !== undefined) throw refusal(problem.message)
}

/** A platform's consent page sends the operator back to it, so a bad one would break there; refuse it here instead. */
function appUrlOf(raw: string): string {
  const value = raw.trim()
  if (!isWebUrl(value)) throw refusal('The app URL must be a full address, such as https://studio.example.com.')
  return value.replace(/\/+$/, '')
}

/** The protocol this backend speaks (shared `STEPRADAR_PROTOCOL`): the studio and the plugin refuse one that speaks another. */
export const protocol = query({
  args: {},
  handler: async (): Promise<number> => STEPRADAR_PROTOCOL,
})
