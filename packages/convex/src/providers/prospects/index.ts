import type { ActionCtx } from '../../_generated/server'
import { providersMode } from '../../lib/env'
import { sessionModel } from '../llm/session'
import { claudeProspects } from './claude'
import { mockProspects } from './mock'
import type { ProspectProvider } from './types'

/** Claude on the operator's Claude session in real mode, each ask answered by `asksBy`, else the mock (ADR 0002). */
export function prospectProvider(ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>, asksBy: number): ProspectProvider {
  return providersMode() === 'real' ? claudeProspects(sessionModel(ctx, asksBy)) : mockProspects
}

export { PROSPECT_PAGES_PER_ASK } from './claude'
export type * from './types'
