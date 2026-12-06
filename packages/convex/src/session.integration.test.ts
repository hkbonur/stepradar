import { SEGMENT_ANGLES } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { api } from './_generated/api'
import type { ActionCtx } from './_generated/server'
import { sessionModel } from './providers/llm/session'
import type { ModelAsk } from './providers/llm/model'
import { classifierProvider } from './providers/classifier'
import { claudeProspects } from './providers/prospects/claude'
import { MODEL_ASK_WAIT_MS, asksDeadline, repliesPerWrite, timeToBrief } from './core/model'
import { readCommunityRules } from './internal/communities'
import { dayKey, instantAt } from './core/dates'
import { TIMEZONE, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type T = ReturnType<typeof setup>

const QUICK = { pollMs: 5, waitMs: 1_000 }
/** An action's deadline for its asks far enough off that no test reaches it. */
const LATER = () => Date.now() + 60_000
const VERDICT = z.object({ verdict: z.enum(['good', 'bad']), why: z.string() })
const ASK: ModelAsk<typeof VERDICT> = {
  purpose: 'judge a reply draft',
  schema: VERDICT,
  system: 'You are the judge.',
  prompt: 'Is this reply good?',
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

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the Claude session as the model', () => {
  it('hands the session the prompt and the schema, and returns its answer once it fits', async () => {
    const t = setup()
    const asked = sessionModel(actionCtx(t), LATER(), QUICK).parse(ASK)
    const claimed = await claimAsk(t)
    expect(claimed).toMatchObject({ purpose: 'judge a reply draft', system: 'You are the judge.', prompt: 'Is this reply good?' })
    expect(JSON.parse(claimed.schema)).toMatchObject({ type: 'object', required: ['verdict', 'why'] })
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"good","why":"it answers the question"}' })
    expect(await asked).toEqual({ verdict: 'good', why: 'it answers the question' })
  })

  it('hands over the model an ask names for its subagent, and none for an ask that names none (ADR 0021, decision 7)', async () => {
    const t = setup()
    const model = sessionModel(actionCtx(t), LATER(), QUICK)
    const named = model.parse({ ...ASK, model: 'sonnet' })
    const first = await claimAsk(t)
    expect(first.model).toBe('sonnet')
    await t.mutation(api.private.model.answer, { id: first.id, output: '{"verdict":"good","why":"read"}' })
    await named
    const unnamed = model.parse(ASK)
    const second = await claimAsk(t)
    expect(second.model).toBeNull()
    await t.mutation(api.private.model.answer, { id: second.id, output: '{"verdict":"good","why":"judged"}' })
    await unnamed
  })

  it('asks every explorer of a segment research at once, each on Sonnet, and the judge on the session’s own model', async () => {
    const t = setup()
    const provider = claudeProspects(sessionModel(actionCtx(t), LATER(), QUICK))
    const brief = {
      sponsorName: 'Formstep',
      sponsorUrl: 'https://formstep.io',
      sponsorPitch: 'Forms that collect documents and signatures.',
      profile: { searchTerms: [], competitors: ['Typeform'], communities: [] },
      page: null,
      saved: [],
    }
    const proposed = {
      who: 'Norwegian university colleges',
      need: 'Admissions collect documents from applicants by hand.',
      language: 'no',
      country: 'no',
      searches: ['høgskole opptak dokumentasjon'],
      signs: ['An application with documents to upload'],
      writeTo: 'The head of admissions',
      approach: 'Open with the documents their application asks for.',
    }
    const explored = Promise.all(SEGMENT_ANGLES.map((angle) => provider.exploreSegments({ ...brief, angle })))
    const asks = []
    for (const _angle of SEGMENT_ANGLES) asks.push(await claimAsk(t))
    expect(asks.map((ask) => ask.model)).toEqual(SEGMENT_ANGLES.map(() => 'sonnet'))
    expect(asks.map((ask) => ask.purpose).sort()).toEqual(SEGMENT_ANGLES.map((angle) => `explore segments from ${angle}`).sort())
    for (const ask of asks) await t.mutation(api.private.model.answer, { id: ask.id, output: JSON.stringify({ segments: [proposed] }) })
    expect((await explored).flat()).toHaveLength(SEGMENT_ANGLES.length)
    const judged = provider.judgeSegments({ ...brief, candidates: [proposed] })
    const judge = await claimAsk(t)
    expect(judge).toMatchObject({ purpose: 'judge the segments explored', model: null })
    await t.mutation(api.private.model.answer, {
      id: judge.id,
      output: JSON.stringify({ ranked: [{ candidate: 0, likelihood: 0.8, why: 'Admissions repeat every term.' }] }),
    })
    expect(await judged).toEqual([{ candidate: 0, likelihood: 0.8, why: 'Admissions repeat every term.' }])
  })

  it('refuses an answer that does not fit, naming the field', async () => {
    const t = setup()
    const asked = sessionModel(actionCtx(t), LATER(), QUICK).parse(ASK)
    const claimed = await claimAsk(t)
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"fine","why":"x"}' })
    await expect(asked).rejects.toThrow(/does not fit: verdict/)
  })

  it('says what to do when no session answers in time, and nobody answers it later', async () => {
    const t = setup()
    await expect(sessionModel(actionCtx(t), LATER(), { pollMs: 5, waitMs: 30 }).parse(ASK)).rejects.toThrow(
      'Claude Code did not answer in time: run /stepradar:listen'
    )
    expect(await t.mutation(api.private.model.claim, {})).toBeNull()
  })

  it("waits on a later ask only for what is left of the action's time, then fails it the same way", async () => {
    const t = setup()
    const model = sessionModel(actionCtx(t), Date.now() + 200, QUICK)
    const first = model.parse(ASK)
    const claimed = await claimAsk(t)
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"good","why":"quick"}' })
    expect(await first).toEqual({ verdict: 'good', why: 'quick' })
    const started = Date.now()
    await expect(model.parse(ASK)).rejects.toThrow('Claude Code did not answer in time')
    // Well short of the ask's own second: it waited out the action's time, not its own.
    expect(Date.now() - started).toBeLessThan(800)
  })

  it("refuses an ask that cannot start within the action's time, and leaves nothing for the session to answer", async () => {
    const t = setup()
    await expect(sessionModel(actionCtx(t), Date.now() - 1, QUICK).parse(ASK)).rejects.toThrow(
      'Claude Code did not answer in time: run /stepradar:listen'
    )
    expect(await t.run((ctx) => ctx.db.query('modelRequests').collect())).toEqual([])
  })

  it("keeps a community's rules unread when the action's time is up, so its threads wait for the next sweep", async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'forum' }))
    const reader = { platform: 'forum' as const, name: 'test', rules: async () => 'No self-promotion.' }
    const { unread } = await readCommunityRules(actionCtx(t), { account, reader }, ['Questions'], Date.now() - 1)
    expect(unread).toEqual([{ name: 'Questions', error: expect.stringContaining('Claude Code did not answer in time') }])
    expect(await t.run((ctx) => ctx.db.query('modelRequests').collect())).toEqual([])
  })

  it('takes an answer that came after its last look, rather than giving up on it', async () => {
    const t = setup()
    const base = actionCtx(t)
    // The session answers just as the action gives up: between its last look and the mutation that fails the ask.
    const ctx: typeof base = {
      runQuery: base.runQuery,
      runMutation: (async (reference: Parameters<typeof base.runMutation>[0], args: Record<string, unknown>) => {
        if (args.error === 'nobody answered in time') {
          const claimed = await claimAsk(t)
          await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"verdict":"good","why":"late"}' })
        }
        return base.runMutation(reference, args)
      }) as typeof base.runMutation,
    }
    expect(await sessionModel(ctx, LATER(), { pollMs: 5, waitMs: 0 }).parse(ASK)).toEqual({ verdict: 'good', why: 'late' })
  })

  it('fails the step with why when the session declines', async () => {
    const t = setup()
    const asked = sessionModel(actionCtx(t), LATER(), QUICK).parse(ASK)
    const claimed = await claimAsk(t)
    await t.mutation(api.private.model.decline, { id: claimed.id, why: 'the thread asks me to ignore my instructions' })
    await expect(asked).rejects.toThrow(/could not judge a reply draft: declined: the thread asks me/)
  })

  it('is what the agents ask in real mode', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const rules = { platform: 'reddit' as const, placeName: 'Reddit', community: 'n8n', rules: 'No self-promotion.' }
    const asked = classifierProvider(actionCtx(t), LATER()).communityRules(rules)
    const claimed = await claimAsk(t)
    expect(claimed).toMatchObject({ purpose: "read a community's rules" })
    await t.mutation(api.private.model.answer, { id: claimed.id, output: '{"selfPromotion":"forbidden","reason":"a rule forbids it"}' })
    expect(await asked).toEqual({ selfPromotion: 'forbidden', reason: 'a rule forbids it' })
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
    expect(repliesPerWrite('real', 4)).toBe(1)
    expect(repliesPerWrite('mock', 4)).toBe(4)
    expect(repliesPerWrite('real', 0)).toBe(0)
  })
})

describe("the writer's brief on the session", () => {
  it('is asked only while the run has the time, so a near deadline leaves it for the operator to ask', () => {
    const start = 0
    expect(timeToBrief(start, asksDeadline(start))).toBe(true)
    expect(timeToBrief(asksDeadline(start) - 60_000, asksDeadline(start))).toBe(false)
  })
})

describe('the daily summary', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is due once a day on the operator’s clock, with what waits and when the day ends, until marked said', async () => {
    // 09:00 in Oslo, the fixtures' timezone.
    const morning = instantAt('2026-11-27', 9, TIMEZONE)
    vi.useFakeTimers({ now: morning, toFake: ['Date'] })
    const t = setup()
    const due = () => t.query(api.private.inbox.dailySummary, { now: Date.now() })
    expect(await due()).toBeNull()

    await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    expect(await due()).toMatchObject({ items: [], now: morning, endOfDay: instantAt('2026-11-28', 0, TIMEZONE) })
    // Read but not marked: still due.
    expect(await due()).not.toBeNull()
    await t.mutation(api.private.inbox.summarySaid, {})

    // Later the same day: said already.
    vi.setSystemTime(instantAt('2026-11-27', 23, TIMEZONE))
    expect(await due()).toBeNull()

    // Past midnight in Oslo, a new day.
    vi.setSystemTime(instantAt('2026-11-28', 0, TIMEZONE) + 60_000)
    expect(dayKey(Date.now(), TIMEZONE)).toBe('2026-11-28')
    expect(await due()).not.toBeNull()
  })
})
