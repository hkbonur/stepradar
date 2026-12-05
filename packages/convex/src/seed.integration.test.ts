import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

afterEach(() => {
  vi.useRealTimers()
})

describe('the demo seed', () => {
  it('fills the inbox with drafts, a comment with its answer and two switchers, writes the thread it heard, and resets to nothing', async () => {
    const t = setup()
    await t.mutation(internal.internal.seed.run, {})
    // Run again on a seeded backend: the demo is there already, so nothing is added.
    await t.mutation(internal.internal.seed.run, {})
    await t.finishAllScheduledFunctions(() => {})
    const inbox = await t.query(api.private.inbox.view, { now: Date.now() })
    const of = (kind: string) => inbox.items.filter((item) => item.kind === kind)
    expect(of('comment').map((item) => item.kind === 'comment' && item.answer)).toEqual(['draft'])
    // Lena on the n8n Community, found by Ada's listener, and Priya on Jotform's answers, found with no account.
    expect(of('switcher').map((item) => [item.place, item.account?.handle ?? null])).toEqual([
      ['Questions', 'ada_automates'],
      ['Jotform answers', null],
    ])
    // Ada's four drafts, and the thread Max heard, which the writer drafted on first run; the comment's answer shows with it.
    expect(of('reply')).toHaveLength(5)
    // The demo runs in mock mode, where nothing waits on a session or the extension.
    expect(inbox.blockers).toEqual([])
    expect(inbox.count).toBe(inbox.items.length)
    const ada = await seededAda(t)
    expect((await t.query(api.private.memory.list, { accountId: ada._id }))?.map((entry) => entry.kind).sort()).toEqual([
      'fact',
      'rule',
      'rule',
    ])

    // A reset that does not name the product deletes nothing.
    await expect(t.mutation(internal.internal.seed.reset, { confirm: 'Acme' })).rejects.toThrow('the workspace of Formstep with it')
    expect(await t.query(api.private.accounts.list, {})).toHaveLength(3)
    expect((await t.mutation(internal.internal.seed.reset, { confirm: 'Formstep' })).deleted).toBeGreaterThan(0)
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
