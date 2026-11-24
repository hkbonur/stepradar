import type { RequestAsk } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import { answerRequest, askExtension, claimNext, failRequest } from './core/requests'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const NOW = Date.UTC(2026, 10, 23, 12)

function ask(subreddit: string): RequestAsk {
  return { kind: 'read_subreddit', subreddit, since: NOW - 86_400_000, limit: 10, known: [], rules: true }
}

describe('requests', () => {
  it('asks once per subreddit while a request waits, and hands each to the extension once', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      const first = await askExtension(ctx, account._id, ask('n8n'), NOW)
      expect(await askExtension(ctx, account._id, ask('n8n'), NOW + 1)).toBe(first)
      await askExtension(ctx, account._id, ask('SaaS'), NOW + 2)

      expect((await claimNext(ctx, NOW + 3))?.ask).toMatchObject({ subreddit: 'n8n' })
      expect((await claimNext(ctx, NOW + 4))?.ask).toMatchObject({ subreddit: 'SaaS' })
      expect(await claimNext(ctx, NOW + 5)).toBeNull()
    })
  })
  it('hands a claim the extension never answered out again after ten minutes', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      await askExtension(ctx, account._id, ask('n8n'), NOW)
      expect(await claimNext(ctx, NOW)).not.toBeNull()
      expect(await claimNext(ctx, NOW + 9 * 60_000)).toBeNull()
      expect((await claimNext(ctx, NOW + 11 * 60_000))?.ask).toMatchObject({ subreddit: 'n8n' })
    })
  })

  it('keeps what the extension answered, and takes no second answer', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      const id = await askExtension(ctx, account._id, ask('n8n'), NOW)
      await claimNext(ctx, NOW)
      const answer = { kind: 'read_subreddit' as const, posts: [], rules: null }
      await answerRequest(ctx, id, answer, NOW + 1)
      expect((await ctx.db.get(id))?.status).toEqual({ kind: 'answered', at: NOW + 1, answer })
      await expect(answerRequest(ctx, id, answer, NOW + 2)).rejects.toThrow(/answered already/)
      expect(await askExtension(ctx, account._id, ask('n8n'), NOW + 3)).not.toBe(id)
    })
  })

  it('keeps why the extension could not read, and asks again next time', async () => {
    const t = setup()
    await t.run(async (ctx) => {
      const account = await insertAccount(ctx, { platform: 'reddit' })
      const id = await askExtension(ctx, account._id, ask('n8n'), NOW)
      await expect(failRequest(ctx, id, 'Reddit showed a challenge', NOW + 1)).rejects.toThrow(/not claimed/)
      await claimNext(ctx, NOW)
      await failRequest(ctx, id, 'Reddit showed a challenge', NOW + 1)
      expect((await ctx.db.get(id))?.status).toEqual({ kind: 'failed', at: NOW + 1, error: 'Reddit showed a challenge' })
      expect(await askExtension(ctx, account._id, ask('n8n'), NOW + 2)).not.toBe(id)
    })
  })
})
