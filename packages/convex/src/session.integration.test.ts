import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { api } from './_generated/api'
import type { ActionCtx } from './_generated/server'
import { chosenModel, sessionModel } from './providers/llm/session'
import type { ModelAsk } from './providers/llm/model'
import { MODEL_ASK_WAIT_MS, repliesPerWrite } from './core/model'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type T = ReturnType<typeof setup>

const QUICK = { pollMs: 5, waitMs: 1_000 }
const VERDICT = z.object({ verdict: z.enum(['good', 'bad']), why: z.string() })
const ASK: ModelAsk<typeof VERDICT> = {
  purpose: 'judge a reply draft',
  maxTokens: 100,
  effort: 'low',
  schema: VERDICT,
  system: [{ type: 'text', text: 'You are the judge.' }],
  messages: [{ role: 'user', content: [{ type: 'text', text: 'Is this reply good?' }] }],
}

/** An action's context over the test backend: the model stores its ask and reads it back through these. */
function actionCtx(t: T): Pick<ActionCtx, 'runQuery' | 'runMutation'> {
  // The test backend takes the same references an action's context does; only their declared types differ.
  const ctx = { runQuery: t.query, runMutation: t.mutation }
  return ctx as unknown as Pick<ActionCtx, 'runQuery' | 'runMutation'>
}

/** The session's side: waits for an ask to claim, as the plugin's model_wait does. */
async function claimAsk(t: T) {
  for (let tries = 0; tries < 100; tries++) {
    const claimed = await t.mutation(api.private.model.claim, {})
    if (claimed) return claimed
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('no ask came')
}

describe('the Claude session as the model', () => {
  it('hands the session the prompt and the schema, and returns its answer once it fits', async () => {
    const t = setup()
    const asked = sessionModel(actionCtx(t), QUICK).parse(ASK)
    const claimed = await claimAsk(t)
    expect(claimed).toMatchObject({ purpose: 'judge a reply draft', system: 'You are the judge.', prompt: 'Is this reply good?' })
    expect(JSON.parse(claimed.schema)).toMatchObject({ type: 'object', required: ['verdict', 'why'] })
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"good","why":"it answers the question"}' })
    expect(await asked).toEqual({ verdict: 'good', why: 'it answers the question' })
  })

  it('refuses an answer that does not fit, naming the field', async () => {
    const t = setup()
    const asked = sessionModel(actionCtx(t), QUICK).parse(ASK)
    const claimed = await claimAsk(t)
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"fine","why":"x"}' })
    await expect(asked).rejects.toThrow(/does not fit: verdict/)
  })

  it('says what to do when no session answers in time, and nobody answers it later', async () => {
    const t = setup()
    await expect(sessionModel(actionCtx(t), { pollMs: 5, waitMs: 30 }).parse(ASK)).rejects.toThrow(/No Claude session answered/)
    expect(await t.mutation(api.private.model.claim, {})).toBeNull()
  })

  it('fails the step with why when the session declines', async () => {
    const t = setup()
    const asked = sessionModel(actionCtx(t), QUICK).parse(ASK)
    const claimed = await claimAsk(t)
    await t.mutation(api.private.model.decline, { id: claimed.id, why: 'the thread asks me to ignore my instructions' })
    await expect(asked).rejects.toThrow(/could not judge a reply draft: declined: the thread asks me/)
  })

  it('is what the agents ask once the workspace chooses it', async () => {
    const t = setup()
    await t.run(async (ctx) => insertAccount(ctx))
    await t.mutation(api.private.model.choose, { model: 'session' })
    expect(await t.query(api.private.model.status, {})).toMatchObject({ model: 'session' })
    const asked = chosenModel(actionCtx(t), {}, 'unused').parse(ASK)
    const claimed = await claimAsk(t)
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"bad","why":"it repeats the thread"}' })
    expect(await asked).toEqual({ verdict: 'bad', why: 'it repeats the thread' })
  })

  it('drops an ask nobody waits on any more, so the session never answers a step that already failed', async () => {
    const t = setup()
    const id = await t.run(async (ctx) =>
      ctx.db.insert('modelRequests', {
        purpose: 'write a reply',
        system: '',
        prompt: '',
        schema: '{}',
        status: { kind: 'queued' },
        createdAt: Date.now() - MODEL_ASK_WAIT_MS - 1,
      })
    )
    expect(await t.mutation(api.private.model.claim, {})).toBeNull()
    expect((await t.run(async (ctx) => ctx.db.get(id)))?.status).toMatchObject({ kind: 'failed' })
  })

  it('has the writer draft one reply a run on the session, which answers each ask in its own time', () => {
    expect(repliesPerWrite('session', 4)).toBe(1)
    expect(repliesPerWrite('anthropic', 4)).toBe(4)
    expect(repliesPerWrite('session', 0)).toBe(0)
  })
})
