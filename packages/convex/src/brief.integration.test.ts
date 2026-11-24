import { ASK_IN_FLIGHT_MS, type ReplyOrigin } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import { mockLlm } from './providers/llm/mock'
import type { BriefAnswer, BriefAsk } from './providers/llm'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

type T = ReturnType<typeof setup>

const LINE = "I'm building Formstep, so take this with salt."

/** A reply in r/n8n by Dana, at `status`, with the comments read under it. */
async function insertReply(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  fields: { status: 'heard' | 'draft'; origin?: ReplyOrigin; text?: string }
): Promise<Id<'replies'>> {
  return ctx.db.insert('replies', {
    accountId: account._id,
    origin: fields.origin ?? 'search',
    inReplyTo: `t3_${Math.random().toString(36).slice(2, 8)}`,
    thread: {
      url: 'https://www.reddit.com/r/n8n/comments/abc/',
      title: 'Send a form from an n8n workflow?',
      text: 'My n8n flow needs one customer to fill in a form and wait for it.',
      postedAt: Date.now() - 3_600_000,
      author: { handle: 'dana', name: 'dana' },
      reach: 12,
      community: 'n8n',
    },
    discussion: [{ author: 'opsjoe', text: 'A Wait node with a webhook does it.', accepted: false }],
    fit: HEARD_FIT,
    status: fields.status,
    text: fields.text ?? '',
    operatorAsked: false,
    heardAt: Date.now(),
    ...(fields.status === 'draft' ? { writtenAt: Date.now(), judgeNote: 'It names the node.' } : {}),
    mock: true,
  })
}

/** A Reddit account whose r/n8n rules forbid self-promotion. */
async function forbiddingAccount(t: T): Promise<Doc<'accounts'>> {
  return t.run(async (ctx) => {
    const account = await insertAccount(ctx, { platform: 'reddit' })
    await ctx.db.insert('communities', {
      accountId: account._id,
      name: 'n8n',
      rulesText: '1. No self-promotion.',
      selfPromotion: 'forbidden',
      reason: 'rule 1',
      rulesReadAt: Date.now(),
    })
    return account
  })
}

const reply = (t: T, id: Id<'replies'>) => t.run((ctx) => ctx.db.get(id))

describe('the brief on a reply draft', () => {
  it('is made as the writer writes a draft to a found thread, from its comments and its rules', async () => {
    const t = setup()
    const asks = vi.spyOn(mockLlm, 'briefDraft')
    const account = await forbiddingAccount(t)
    const id = await t.run((ctx) => insertReply(ctx, account, { status: 'heard' }))
    expect(await t.action(internal.internal.replies.writeReplies, { accountId: account._id })).toMatchObject({ drafts: 1, briefed: 1 })

    const ask: BriefAsk | undefined = asks.mock.calls[0]?.[0]
    expect(ask?.discussion).toEqual([{ author: 'opsjoe', text: 'A Wait node with a webhook does it.', accepted: false }])
    expect(ask?.community).toEqual({ name: 'n8n', rules: '1. No self-promotion.' })
    expect(ask?.sponsor).toEqual({ allowed: false, why: 'r/n8n says no self-promotion, so a reply here never names Formstep.' })
    const written = await reply(t, id)
    expect(written?.briefAsk).toBeUndefined()
    expect(written?.brief).toMatchObject({ verdict: 'post', recommended: { kind: 'draft' }, draft: written?.text })
    // The rules forbid the sponsor here, so no variant names it.
    expect(written?.brief?.variants.map((variant) => variant.label)).toEqual(['Short answer', 'With a question back'])
  })

  it('is not made for the answer to a comment, which the open item shows without one', async () => {
    const t = setup()
    const asks = vi.spyOn(mockLlm, 'briefDraft')
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    await t.run((ctx) => insertReply(ctx, account, { status: 'heard', origin: 'comment' }))
    await t.action(internal.internal.replies.writeReplies, { accountId: account._id })
    expect(asks).not.toHaveBeenCalled()
  })

  it('is made again on the draft as the operator edited it, and never changes the draft', async () => {
    const t = setup()
    const account = await forbiddingAccount(t)
    const id = await t.run((ctx) => insertReply(ctx, account, { status: 'draft', text: 'Use a Wait node.' }))
    await t.mutation(api.private.brief.ask, { replyId: id, draft: 'Use a Wait node, then resume it from the form.' })
    expect((await reply(t, id))?.briefAsk).toMatchObject({ kind: 'asking' })
    await t.finishAllScheduledFunctions(() => {})

    const briefed = await reply(t, id)
    expect(briefed?.text).toBe('Use a Wait node.')
    expect(briefed?.briefAsk).toBeUndefined()
    expect(briefed?.brief).toMatchObject({ draft: 'Use a Wait node, then resume it from the form.' })
    expect(briefed?.brief?.summary).toBe('dana asks: Send a form from an n8n workflow?')
  })

  it('takes one ask at a time, until the action that asked can no longer answer', async () => {
    vi.useFakeTimers()
    const t = setup()
    const account = await forbiddingAccount(t)
    const id = await t.run((ctx) => insertReply(ctx, account, { status: 'draft', text: 'Use a Wait node.' }))
    await t.mutation(api.private.brief.ask, { replyId: id, draft: 'Use a Wait node.' })
    await expect(t.mutation(api.private.brief.ask, { replyId: id, draft: 'Use a Wait node.' })).rejects.toThrow(
      'Claude is already briefing this draft'
    )
    vi.advanceTimersByTime(ASK_IN_FLIGHT_MS)
    await t.mutation(api.private.brief.ask, { replyId: id, draft: 'Use a Wait node.' })
  })

  it('keeps a variant that still breaks a rule with its problems, and fails a pick that names no variant', async () => {
    const t = setup()
    const account = await forbiddingAccount(t)
    const id = await t.run((ctx) => insertReply(ctx, account, { status: 'draft', text: 'Use a Wait node.' }))
    const answer: BriefAnswer = {
      summary: 'Dana wants a form mid flow.',
      discussion: 'opsjoe suggested a Wait node.',
      rules: 'No self-promotion.',
      verdict: 'post_unnamed',
      why: 'It answers.',
      variants: [
        { label: 'Short answer', text: 'A Wait node.' },
        { label: 'Names Formstep', text: `${LINE} Formstep does that.` },
      ],
      recommended: 'Short answer',
      recommendedWhy: 'It is the fix.',
      guidance: ['Check the comments.', 'Say it in your words.'],
    }
    const asks = vi.spyOn(mockLlm, 'briefDraft').mockResolvedValue(answer)
    await t.mutation(api.private.brief.ask, { replyId: id, draft: 'Use a Wait node.' })
    await t.finishAllScheduledFunctions(() => {})
    // Asked once more with the problem named, then kept with it.
    expect(asks).toHaveBeenCalledTimes(2)
    expect(asks.mock.calls[1]?.[0].problems).toEqual(['Variant "Names Formstep": Leave Formstep out: r/n8n says no self-promotion.'])
    expect((await reply(t, id))?.brief?.variants[1]?.problems).toEqual(['Leave Formstep out: r/n8n says no self-promotion.'])

    asks.mockResolvedValue({
      ...answer,
      variants: [answer.variants[0] ?? { label: '', text: '' }, answer.variants[0] ?? { label: '', text: '' }],
      recommended: 'Longer answer',
    })
    await t.mutation(api.private.brief.ask, { replyId: id, draft: 'Use a Wait node.' })
    await t.finishAllScheduledFunctions(() => {})
    const failed = await reply(t, id)
    expect(failed?.briefAsk).toMatchObject({ kind: 'failed', error: expect.stringContaining('recommends "Longer answer"') })
    // The last brief stays, for the operator to read while they ask again.
    expect(failed?.brief?.verdict).toBe('post_unnamed')
  })

  it('takes no ask on a draft that left the inbox', async () => {
    const t = setup()
    const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
    const id = await t.run(async (ctx) => {
      const inserted = await insertReply(ctx, account, { status: 'draft', text: 'x' })
      await ctx.db.patch(inserted, { status: 'skipped' })
      return inserted
    })
    await expect(t.mutation(api.private.brief.ask, { replyId: id, draft: 'x' })).rejects.toThrow('no longer waits for you')
  })
})
