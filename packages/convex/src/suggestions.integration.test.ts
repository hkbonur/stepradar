import { describe, expect, it } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

async function insertSignal(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  fields: Pick<Doc<'signals'>, 'source' | 'externalId' | 'title'> & Partial<Doc<'signals'>>
): Promise<Id<'signals'>> {
  return ctx.db.insert('signals', {
    accountId: account._id,
    url: `https://x.com/dana/status/${fields.externalId}`,
    summary: 'People ask this every week.',
    score: 10,
    topics: [],
    status: 'new',
    foundAt: Date.now(),
    mock: true,
    ...fields,
  })
}

describe('suggestions the operator asks the agents for', () => {
  it('lets the researcher, the analyst and the writer speak in turn, and keeps only suggestions on a signal they read', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    const { thread, term } = await t.run(async (ctx) => ({
      thread: await insertSignal(ctx, account, { source: 'x', externalId: '41', title: 'How do you dedupe a webhook?' }),
      term: await insertSignal(ctx, account, { source: 'search', externalId: 'webhook retries', title: 'webhook retries' }),
      dismissed: await insertSignal(ctx, account, { source: 'x', externalId: '42', title: 'An advert', status: 'dismissed' }),
    }))
    expect(await t.query(api.private.suggestions.latest, { accountId: account._id })).toBeNull()

    const roundId = await t.mutation(api.private.suggestions.ask, { accountId: account._id })
    expect(await t.query(api.private.suggestions.latest, { accountId: account._id })).toMatchObject({ status: { kind: 'discussing' } })
    // A second ask while the agents discuss is refused in words.
    await expect(t.mutation(api.private.suggestions.ask, { accountId: account._id })).rejects.toThrow(
      'The agents are already discussing this account'
    )
    await t.finishAllScheduledFunctions(() => {})

    const round = await t.query(api.private.suggestions.latest, { accountId: account._id })
    expect(round?.status).toEqual({ kind: 'ready' })
    expect(round?.turns.map((turn) => turn.agent)).toEqual(['researcher', 'analyst', 'writer'])
    expect(round?.turns.every((turn) => turn.text.includes('[s'))).toBe(true)
    // The mock also draws one on a signal nobody read, which is left out; nothing is drawn on the dismissed signal.
    expect(round?.suggestions.map((suggestion) => [suggestion.kind, suggestion.signalId, suggestion.signal?.title])).toEqual([
      ['reply', thread, 'How do you dedupe a webhook?'],
      ['post', term, 'webhook retries'],
    ])
    // Nothing was created: no post, no reply.
    expect(
      await t.run(async (ctx) => [(await ctx.db.query('posts').collect()).length, (await ctx.db.query('replies').collect()).length])
    ).toEqual([0, 0])

    await t.mutation(api.private.suggestions.taken, { roundId, signalId: thread })
    const after = await t.query(api.private.suggestions.latest, { accountId: account._id })
    expect(after?.suggestions.map((suggestion) => suggestion.takenAt !== undefined)).toEqual([true, false])
    // Asked again, a new round starts.
    await t.mutation(api.private.suggestions.ask, { accountId: account._id })
    expect(await t.query(api.private.suggestions.latest, { accountId: account._id })).toMatchObject({
      status: { kind: 'discussing' },
      suggestions: [],
    })
  })

  it('says where the discussion failed, and takes a new ask after it', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    await t.mutation(api.private.suggestions.ask, { accountId: account._id })
    const round = await t.query(api.private.suggestions.latest, { accountId: account._id })
    if (!round) throw new Error('no round')
    await t.mutation(internal.internal.suggestions.fail, { roundId: round._id, error: 'The writer said nothing in the discussion' })
    expect(await t.query(api.private.suggestions.latest, { accountId: account._id })).toMatchObject({
      status: { kind: 'failed', error: 'The writer said nothing in the discussion' },
    })
    await t.mutation(api.private.suggestions.ask, { accountId: account._id })
  })

  it('refuses a reply on a signal whose thread no reader reads, and says what to do', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx))
    const signalId = await t.run((ctx) =>
      insertSignal(ctx, account, { source: 'x', externalId: '41', title: 'How do you dedupe a webhook?' })
    )
    await expect(t.action(api.private.replies.answerSignal, { signalId })).rejects.toThrow(
      'Stepradar cannot read threads on X: open the thread and paste it on the replies page.'
    )
  })
})
