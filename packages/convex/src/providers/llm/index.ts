import type { ProviderKeys } from '../../core/keys'
import type { ActionCtx } from '../../_generated/server'
import { providersMode } from '../../lib/env'
import { WRITER_MODEL, anthropicLlm } from './anthropic'
import { chosenModel } from './session'
import { mockLlm } from './mock'
import type { LlmProvider } from './types'

/** Claude in real mode, on the operator's key or their Claude session as the workspace chose (providers/llm/session.ts), else the mock. */
export function llmProvider(ctx: Pick<ActionCtx, 'runQuery' | 'runMutation'>, keys: ProviderKeys): LlmProvider {
  return providersMode() === 'real' ? anthropicLlm(chosenModel(ctx, keys, WRITER_MODEL)) : mockLlm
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
