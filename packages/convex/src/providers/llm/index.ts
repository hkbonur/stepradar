import type { ProviderKeys } from '../../core/keys'
import { providersMode } from '../../lib/env'
import { WRITER_MODEL, anthropicLlm } from './anthropic'
import { anthropicModel } from './model'
import { mockLlm } from './mock'
import type { LlmProvider } from './types'

/** Claude on the operator's stored keys in real mode (core/keys.ts), else the mock. */
export function llmProvider(keys: ProviderKeys): LlmProvider {
  return providersMode() === 'real' ? anthropicLlm(anthropicModel(keys, WRITER_MODEL)) : mockLlm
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
