import type Anthropic from '@anthropic-ai/sdk'
import { fieldsWrong } from '@stepradar/shared'
import { z } from 'zod'
import { internal } from '../../_generated/api'
import type { ActionCtx } from '../../_generated/server'
import type { ProviderKeys } from '../../core/keys'
import { MODEL_ASK_WAIT_MS } from '../../core/model'
import { refusal } from '../../lib/errors'
import { anthropicModel, type Model } from './model'

/** What a model needs of the action it runs in: to store an ask and read it back. */
type ModelCtx = Pick<ActionCtx, 'runQuery' | 'runMutation'>

/** How often the waiting action looks for the session's answer, and how long it waits at most (an action runs ten minutes). */
const TIMING = { pollMs: 1_500, waitMs: MODEL_ASK_WAIT_MS }

/**
 * The operator's Claude session as the model (ADR 0009, decision 2): the
 * ask is stored as a model request with the JSON schema its answer must fit,
 * the session answers through Stepradar's plugin, and this action waits on
 * the row and checks the answer against the same schema the Anthropic
 * transport is held to. No session in time is a refusal that says what to
 * do, never a fallback to the key.
 */
export function sessionModel(ctx: ModelCtx, timing = TIMING): Model {
  return {
    async parse(ask) {
      const id = await ctx.runMutation(internal.internal.model.ask, {
        purpose: ask.purpose,
        system: (ask.system ?? []).map((block) => block.text).join('\n\n'),
        prompt: ask.messages.map(messageText).join('\n\n'),
        schema: JSON.stringify(z.toJSONSchema(ask.schema)),
      })
      for (const until = Date.now() + timing.waitMs; Date.now() < until; await sleep(timing.pollMs)) {
        const status = await ctx.runQuery(internal.internal.model.status, { id })
        if (status?.kind === 'failed') throw new Error(`The Claude session could not ${ask.purpose}: ${status.error}`)
        if (status?.kind !== 'answered') continue
        const parsed = ask.schema.safeParse(jsonOf(status.output))
        if (!parsed.success) throw new Error(`The Claude session's answer to "${ask.purpose}" does not fit: ${fieldsWrong(parsed.error)}`)
        return parsed.data
      }
      await ctx.runMutation(internal.internal.model.giveUp, { id, error: 'nobody answered in time' })
      throw refusal(
        `No Claude session answered within ${Math.round(timing.waitMs / 60_000)} minutes: run /stepradar:listen in Claude Code with Stepradar's plugin, or choose the Anthropic key on the Providers page.`
      )
    },
  }
}

/**
 * The model the workspace chose (shared LANGUAGE_MODELS), read at each ask,
 * so a switch on the Providers page holds from the next ask on.
 */
export function chosenModel(ctx: ModelCtx, keys: ProviderKeys, anthropic: string): Model {
  return {
    async parse(ask) {
      const chosen = await ctx.runQuery(internal.internal.model.languageModel, {})
      return chosen === 'session' ? sessionModel(ctx).parse(ask) : anthropicModel(keys, anthropic).parse(ask)
    },
  }
}

function messageText(message: Anthropic.MessageParam): string {
  if (typeof message.content === 'string') return message.content
  return message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n\n')
}

/** The session's answer as JSON, or the text itself, which the schema then refuses with why. */
function jsonOf(output: string): unknown {
  try {
    return JSON.parse(output)
  } catch {
    return output
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
