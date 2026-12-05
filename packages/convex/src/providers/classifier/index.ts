import { placeLabel, placeOf } from '@stepradar/shared'
import { providersMode } from '../../lib/env'
import { claudeClassifier } from './claude'
import { sessionModel } from '../llm/session'
import type { ActionCtx } from '../../_generated/server'
import { mockClassifier } from './mock'
import type { ClassifierProvider, ClassifyBrief } from './types'
import type { Doc } from '../../_generated/dataModel'

/** Claude on the operator's Claude session in real mode, each ask answered by `asksBy` (providers/llm/session.ts), else the mock. */
export function classifierProvider(ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>, asksBy: number): ClassifierProvider {
  return providersMode() === 'real' ? claudeClassifier(sessionModel(ctx, asksBy)) : mockClassifier
}

/** What the classifier reads the account's posts against: its platform, its niche and its workspace's sponsor. */
export function classifyBriefOf(
  account: Doc<'accounts'>,
  workspace: Doc<'workspaces'>,
  posts: ClassifyBrief['posts'],
  examples: ClassifyBrief['examples']
): ClassifyBrief {
  return {
    platform: account.platform,
    placeName: placeLabel(placeOf(account)),
    niche: account.niche,
    sponsorName: workspace.sponsorName,
    sponsorPitch: workspace.sponsorPitch,
    competitors: workspace.sponsorProfile.competitors,
    searchTerms: workspace.sponsorProfile.searchTerms,
    posts,
    examples,
  }
}

export type { BacklinkPageRead, BacklinkPagesBrief } from './types'
