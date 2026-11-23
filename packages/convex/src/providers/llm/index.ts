import type { ActionCtx } from '../../_generated/server'
import { providersMode } from '../../lib/env'
import { claudeLlm } from './claude'
import { sessionModel } from './session'
import { mockLlm } from './mock'
import type { LlmProvider } from './types'

/** Claude on the operator's Claude session in real mode (providers/llm/session.ts), else the mock. */
export function llmProvider(ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>): LlmProvider {
  return providersMode() === 'real' ? claudeLlm(sessionModel(ctx)) : mockLlm
}
export type {
  LlmProvider,
  AccountItemSample,
  AccountBrief,
  PostedLately,
  ReplyBrief,
  ReplyDraft,
  SwitcherMessageBrief,
  VoiceBrief,
  VoiceDraft,
} from './types'
