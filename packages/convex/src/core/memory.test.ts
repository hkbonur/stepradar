import { describe, expect, it } from 'vitest'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { insertAccount } from '../../test/fixtures'
import { setup } from '../../test/setup'
import { addMemory, retireMemory, writerMemory } from './memory'

const HOUR = 3_600_000
const NOW = Date.UTC(2026, 9, 13, 6, 15)

async function insertEntry(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  fields: Pick<Doc<'memories'>, 'kind' | 'text' | 'createdAt'> & { status?: Doc<'memories'>['status'] }
): Promise<Id<'memories'>> {
  return ctx.db.insert('memories', { accountId: account._id, status: 'active', ...fields })
}

describe('addMemory', () => {
  it('stores a fact as a sentence, and never the same words twice as either kind', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)

      const memoryId = await addMemory(ctx, account, { kind: 'fact', text: 'viewers like dark mode', now: NOW })

      expect(await ctx.db.get(memoryId)).toMatchObject({ kind: 'fact', text: 'Viewers like dark mode.', status: 'active', createdAt: NOW })
      await expect(addMemory(ctx, account, { kind: 'rule', text: 'Viewers like  dark mode', now: NOW })).rejects.toThrow(
        'already keeps that: "Viewers like dark mode."'
      )
      await expect(addMemory(ctx, account, { kind: 'rule', text: '   ', now: NOW })).rejects.toThrow('Say what to remember.')
    })
  })
})

describe('retireMemory', () => {
  it('forgets a rule, and refuses an entry already retired', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      const ruleId = await insertEntry(ctx, account, { kind: 'rule', text: 'Never say "guys".', createdAt: NOW })

      await retireMemory(ctx, ruleId, NOW + HOUR)

      expect(await ctx.db.get(ruleId)).toMatchObject({ status: 'retired', retiredAt: NOW + HOUR })
      await expect(retireMemory(ctx, ruleId, NOW + HOUR)).rejects.toThrow('This entry is no longer active.')
    })
  })
})

describe('writerMemory', () => {
  it('hands the writer the active rules and facts, newest first and at most ten of each', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx)
      await insertEntry(ctx, account, { kind: 'rule', text: 'Never say "guys".', createdAt: NOW - HOUR })
      await insertEntry(ctx, account, { kind: 'rule', text: 'Always show the URL bar.', createdAt: NOW })
      await insertEntry(ctx, account, { kind: 'rule', text: 'A forgotten rule.', createdAt: NOW, status: 'retired' })
      for (let index = 0; index < 12; index += 1) {
        await insertEntry(ctx, account, { kind: 'fact', text: `Fact ${index}.`, createdAt: NOW + index })
      }

      expect(await writerMemory(ctx, account._id)).toEqual({
        rules: ['Always show the URL bar.', 'Never say "guys".'],
        facts: Array.from({ length: 10 }, (_, index) => `Fact ${11 - index}.`),
      })
    })
  })
})
