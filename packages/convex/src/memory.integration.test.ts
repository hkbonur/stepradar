import { describe, expect, it } from 'vitest'
import { api } from './_generated/api'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

/** The account's page of rules and facts: add a rule or a fact, list the entries, remove one. */
describe('the rules and facts page', () => {
  it('adds a rule, refuses the same words again and an empty one, and removes it for good', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))

    const memoryId = await t.mutation(api.private.memory.add, { accountId: account._id, kind: 'rule', text: 'never say "guys"' })
    await expect(t.mutation(api.private.memory.add, { accountId: account._id, kind: 'fact', text: 'Never say "guys".' })).rejects.toThrow(
      'u/ada_automates already keeps that: "Never say "guys""'
    )
    await expect(t.mutation(api.private.memory.add, { accountId: account._id, kind: 'fact', text: ' ' })).rejects.toThrow(
      'Say what to remember.'
    )
    expect((await t.query(api.private.memory.list, { accountId: account._id }))?.map((entry) => [entry.kind, entry.text])).toEqual([
      ['rule', 'Never say "guys"'],
    ])

    await t.mutation(api.private.memory.remove, { memoryId })
    expect(await t.query(api.private.memory.list, { accountId: account._id })).toEqual([])
    await expect(t.mutation(api.private.memory.remove, { memoryId })).rejects.toThrow('This entry is already removed.')
  })
})
