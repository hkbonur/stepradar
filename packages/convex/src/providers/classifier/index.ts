import { placeLabel, placeOf } from '@stepradar/shared'
import type { ProviderKeys } from '../../core/keys'
import { providersMode } from '../../lib/env'
import { CLASSIFIER_MODEL, anthropicClassifier } from './anthropic'
import { chosenModel } from '../llm/session'
import type { ActionCtx } from '../../_generated/server'
import { mockClassifier } from './mock'
import type { ClassifierProvider, ClassifyBrief } from './types'
import type { Doc } from '../../_generated/dataModel'

/**
 * Claude Haiku in real mode. Typesafe's Jev is a candidate second adapter,
 * once it matches Haiku on the operator's labelled threads (docs/plan.md,
 * slice 3).
 */
export function classifierProvider(ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>, keys: ProviderKeys): ClassifierProvider {
  return providersMode() === 'real' ? anthropicClassifier(chosenModel(ctx, keys, CLASSIFIER_MODEL)) : mockClassifier
}

/**
 * What the classifier reads threads against before any account exists (the
 * community finder on the setup): the sponsor alone, its pitch as the niche,
 * on Reddit and the open web, with no examples yet.
 */
export function workspaceBriefOf(workspace: Doc<'workspaces'>, posts: ClassifyBrief['posts']): ClassifyBrief {
  return {
    platform: 'reddit',
    placeName: 'Reddit and the open web',
    niche: workspace.sponsorPitch,
    audience: undefined,
    sponsorName: workspace.sponsorName,
    sponsorPitch: workspace.sponsorPitch,
    competitors: workspace.sponsorProfile.competitors,
    searchTerms: workspace.sponsorProfile.searchTerms,
    posts,
    examples: [],
  }
}

/** What the classifier reads the account's posts against: its platform, niche, audience and its workspace's sponsor. */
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
    audience: account.audience,
    sponsorName: workspace.sponsorName,
    sponsorPitch: workspace.sponsorPitch,
    competitors: workspace.sponsorProfile.competitors,
    searchTerms: workspace.sponsorProfile.searchTerms,
    posts,
    examples,
  }
}
