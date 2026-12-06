import { fieldsWrong } from '@stepradar/shared'
import { z } from 'zod'
import { internal } from '../../_generated/api'
import type { ActionCtx } from '../../_generated/server'
import { MODEL_ASK_WAIT_MS, NO_SESSION_REFUSAL } from '../../core/model'
import { refusal } from '../../lib/errors'
import type { Model } from './model'

/** What a model needs of the action it runs in: to store an ask and read it back. */
type ModelCtx = Pick<ActionCtx, 'runQuery' | 'runMutation'>

/** How often the waiting action looks for the session's answer, and how long it waits on one ask at most. */
const TIMING = { pollMs: 1_500, waitMs: MODEL_ASK_WAIT_MS }

/**
 * The operator's Claude session as the model (ADR 0010, decision 2): the
 * ask is stored as a model request with the JSON schema its answer must fit,
 * the session answers through Stepradar's plugin, and this action waits on
 * the row and checks the answer against that schema. Every ask waits until
 * `asksBy` at most, the deadline the action set at its start (core/model.ts
 * `asksDeadline`), so its asks together end within its time; one that cannot
 * start by then is not stored. No answer in time is a refusal that says what
 * to do; so is what the session said instead of an answer, or an answer that
 * does not fit, since the operator reads them.
 */
export function sessionModel(ctx: ModelCtx, asksBy: number, timing = TIMING): Model {
  return {
    async parse(ask) {
      const start = Date.now()
      if (start >= asksBy) throw refusal(NO_SESSION_REFUSAL)
      const id = await ctx.runMutation(internal.internal.model.ask, {
        purpose: ask.purpose,
        system: ask.system ?? '',
        prompt: ask.prompt,
        schema: JSON.stringify(z.toJSONSchema(ask.schema)),
        ...(ask.model === undefined ? {} : { model: ask.model }),
      })
      const checked = (output: string) => {
        const parsed = ask.schema.safeParse(jsonOf(output))
        if (!parsed.success) throw refusal(`The Claude session's answer to "${ask.purpose}" does not fit: ${fieldsWrong(parsed.error)}`)
        return parsed.data
      }
      for (const until = Math.min(start + timing.waitMs, asksBy); Date.now() < until; await sleep(timing.pollMs)) {
        const status = await ctx.runQuery(internal.internal.model.status, { id })
        if (status?.kind === 'failed') throw refusal(`The Claude session could not ${ask.purpose}: ${status.error}`)
        if (status?.kind === 'answered') return checked(status.output)
      }
      // An answer that came after the last look is still taken; giving up fails only an ask nobody answered.
      const last = await ctx.runMutation(internal.internal.model.giveUp, { id, error: 'nobody answered in time' })
      if (last?.kind === 'answered') return checked(last.output)
      throw refusal(NO_SESSION_REFUSAL)
    },
  }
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
