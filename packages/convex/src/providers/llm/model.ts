import type { AskModel } from '@stepradar/shared'
import type { z } from 'zod'

/**
 * One ask of a language model: what it is for, the system prompt and the
 * prompt, and the schema its answer must fit. The operator's Claude session
 * answers it (ADR 0010, decision 2), so the prompts and the checks on the
 * answer live with each adapter.
 */
export interface ModelAsk<T extends z.ZodType> {
  /** What the ask is for, in a few words the session reads first ("write a reply"). */
  purpose: string
  schema: T
  system?: string
  prompt: string
  /** The model the subagent that answers it runs on (ADR 0021, decision 7): named for an ask that reads or explores, left out for one that judges or writes, which the session's own model answers. */
  model?: AskModel
}

export interface Model {
  /** The answer, fitting the schema; throws when the model declines or answers something else. */
  parse<T extends z.ZodType>(ask: ModelAsk<T>): Promise<z.infer<T>>
}
