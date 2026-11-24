import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc } from './_generated/dataModel'
import { instantAt } from './core/dates'
import { TIMEZONE, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

// A query for the profile's names hears someone stuck with a competitor it names (test/listener.ts).
vi.mock('./providers/platforms/mock/search', async () => {
  const { testListener } = await import('../test/listener')
  return { mockSearch: () => testListener }
})

type Test = ReturnType<typeof setup>

const MORNING = instantAt('2026-10-14', 8, TIMEZONE)

beforeEach(() => {
  vi.useFakeTimers({ now: MORNING, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
})

async function listenNow(t: Test, account: Doc<'accounts'>): Promise<void> {
  await t.mutation(api.private.replies.listenNow, { accountId: account._id })
  await t.finishAllScheduledFunctions(() => {})
}

/** The switchers the inbox lists, each read whole as the open item reads it. */
async function switchersInInbox(t: Test) {
  const now = Date.now()
  const items = (await t.query(api.private.inbox.view, { now })).items.flatMap((item) => (item.kind === 'switcher' ? [item] : []))
  const shown = []
  for (const item of items) {
    const open = await t.query(api.private.inbox.item, { item: { kind: 'switcher', id: item.id }, now })
    if (open?.kind !== 'switcher') throw new Error(`switcher ${item.id} does not open`)
    shown.push(open)
  }
  return { shown, total: items.length }
}

/** People stuck with a competitor (ADR 0007): found by the listener, kept once, listed in the inbox until the operator decides. */
describe('switchers', () => {
  it('lists in the inbox whom the listener found stuck with a competitor, each thread once, until the operator decides', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await listenNow(t, account)
    // Without competitors in the profile, nobody is stuck with one.
    expect((await switchersInInbox(t)).total).toBe(0)

    await t.run(async (ctx) => {
      await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Typeform'], searchTerms: [] } })
    })
    await listenNow(t, account)
    const found = await switchersInInbox(t)
    expect(found.total).toBeGreaterThan(0)
    for (const row of found.shown) {
      expect(row.switcher.stuckWith.competitor).toBe('Typeform')
      expect(row.switcher.text.toLowerCase()).toContain('typeform')
      expect(row.profileUrl).toBe(`https://www.reddit.com/user/${row.switcher.author.handle}`)
      expect(row.account?._id).toBe(account._id)
    }

    // The same window heard again keeps nobody twice.
    await listenNow(t, account)
    expect((await switchersInInbox(t)).total).toBe(found.total)

    const [first] = found.shown
    if (first === undefined) throw new Error('no switcher listed')
    await t.mutation(api.private.switchers.contacted, { switcherId: first.switcher._id })
    expect((await switchersInInbox(t)).total).toBe(found.total - 1)
    await expect(t.mutation(api.private.switchers.letGo, { switcherId: first.switcher._id })).rejects.toThrow('already marked')
    const contacted = await t.run((ctx) => ctx.db.get(first.switcher._id))
    expect(contacted).toMatchObject({ status: 'contacted', decidedAt: expect.any(Number) })
  })

  it('drafts a message to a switcher only when the operator asks, with the affiliation line', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await t.run(async (ctx) => {
      await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Typeform'], searchTerms: [] } })
    })
    await listenNow(t, account)
    const [row] = (await switchersInInbox(t)).shown
    if (row === undefined) throw new Error('no switcher listed')
    // Nothing is drafted until the operator asks.
    expect(row.switcher.message).toBeUndefined()

    const text = await t.action(api.private.switchers.draftMessage, { switcherId: row.switcher._id })
    expect(text).toContain(account.affiliationLine)
    expect(text).toContain(row.switcher.stuckWith.problem)
    const [after] = (await switchersInInbox(t)).shown
    expect(after?.switcher.message).toMatchObject({ text, draftedAt: expect.any(Number) })

    await t.mutation(api.private.switchers.letGo, { switcherId: row.switcher._id })
    await expect(t.action(api.private.switchers.draftMessage, { switcherId: row.switcher._id })).rejects.toThrow('already marked')
  })
})
