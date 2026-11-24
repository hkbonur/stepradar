import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

afterEach(() => {
  vi.useRealTimers()
})

describe('the demo seed', () => {
  it('fills Today with drafts, a comment with its answer and a switcher, writes the thread it heard, and resets to nothing', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    // Run again on a seeded backend: the demo is there already, so nothing is added.
    await t.mutation(internal.internal.seed.run, {})
    await t.finishAllScheduledFunctions(() => {})
    const today = await t.query(api.private.today.view, { now: Date.now() })
    expect(today.comments.total).toBe(1)
    expect(today.comments.shown[0]?.answer.kind).toBe('draft')
    expect(today.switchers.total).toBe(1)
    // Ada's four drafts, and the thread Max heard, which the writer drafted on first run.
    expect(today.drafts.total).toBe(5)
    const ada = await seededAda(t)
    expect((await t.query(api.private.memory.list, { accountId: ada._id }))?.map((entry) => entry.kind).sort()).toEqual([
      'fact',
      'rule',
      'rule',
    ])

    expect((await t.mutation(internal.internal.seed.reset, {})).deleted).toBeGreaterThan(0)
    expect(await t.query(api.private.accounts.list, {})).toEqual([])
    await t.mutation(internal.internal.seed.run, {})
    expect(await t.query(api.private.accounts.list, {})).toHaveLength(3)
  })

  it('shows an account as working while one of its jobs is queued or running', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    await t.finishAllScheduledFunctions(() => {})
    const accountId = (await t.run((ctx) => insertAccount(ctx, { handle: 'iris_ships', platform: 'reddit' })))._id
    expect((await t.query(api.private.accounts.list, {})).find((account) => account._id === accountId)?.working).toBe(false)
    await t.mutation(api.private.replies.listenNow, { accountId })
    const queued = await t.query(api.private.accounts.list, {})
    expect(queued.find((account) => account._id === accountId)).toMatchObject({ working: true })
    await t.finishAllScheduledFunctions(() => {})
    const idle = await t.query(api.private.accounts.list, {})
    expect(idle.find((account) => account._id === accountId)?.working).toBe(false)
  })
})

async function seededAda(t: ReturnType<typeof setup>) {
  const ada = (await t.query(api.private.accounts.list, {})).find(
    (account) => account.handle === 'ada_automates' && account.platform === 'reddit'
  )
  if (!ada) throw new Error('seed has no Ada')
  return ada
}
