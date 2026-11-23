import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { z } from 'zod'
import { requireKey, type ProviderKeys } from '../../core/keys'

/**
 * One ask of a language model: a system prompt and the conversation, and the
 * schema its answer must fit. The Anthropic key and the operator's Claude
 * session (ADR 0009, decision 2) both answer it, so the prompts and the
 * checks on the answer are one.
 */
export interface ModelAsk<T extends z.ZodType> {
  /** What the ask is for, in a few words the session reads first ("write a reply"). */
  purpose: string
  maxTokens: number
  effort: 'low' | 'medium' | 'high'
  schema: T
  system?: Anthropic.TextBlockParam[]
  messages: Anthropic.MessageParam[]
}

export interface Model {
  /** The answer, fitting the schema; throws when the model declines or answers something else. */
  parse<T extends z.ZodType>(ask: ModelAsk<T>): Promise<z.infer<T>>
}

/** Claude through Anthropic's API, on the operator's stored key (ADR 0005): the adapter names which model. */
export function anthropicModel(keys: ProviderKeys, model: string): Model {
  return {
    async parse(ask) {
      const client = new Anthropic({ apiKey: requireKey(keys, 'ANTHROPIC_API_KEY') })
      const response = await client.messages.parse({
        model,
        max_tokens: ask.maxTokens,
        output_config: { effort: ask.effort, format: zodOutputFormat(ask.schema) },
        ...(ask.system === undefined ? {} : { system: ask.system }),
        messages: ask.messages,
      })
      if (response.stop_reason === 'refusal') throw new Error('The model declined to answer')
      if (response.parsed_output === null || response.parsed_output === undefined) throw new Error('The model returned no answer that fits')
      return response.parsed_output
    },
  }
}
