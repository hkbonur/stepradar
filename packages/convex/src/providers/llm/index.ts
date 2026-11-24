import type { ActionCtx } from '../../_generated/server'
import { providersMode } from '../../lib/env'
import { claudeLlm } from './claude'
import { sessionModel } from './session'
import { mockLlm } from './mock'
import type { LlmProvider } from './types'

/** Claude on the operator's Claude session in real mode, each ask answered by `asksBy` (providers/llm/session.ts), else the mock. */
export function llmProvider(ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>, asksBy: number): LlmProvider {
  return providersMode() === 'real' ? claudeLlm(sessionModel(ctx, asksBy)) : mockLlm
}
export type {
  LlmProvider,
  AccountBrief,
  ReplyBrief,
  ReplyDraft,
  SwitcherMessageBrief,
  DraftAsk,
  BriefAsk,
  BriefAnswer,
  DraftChatAsk,
  DraftChatAnswer,
} from './types'
