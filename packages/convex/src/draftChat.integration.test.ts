import { ASK_IN_FLIGHT_MS, DRAFT_CHAT_LIMITS } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { mockLlm } from './providers/llm/mock'
import { HEARD_FIT, insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

type T = ReturnType<typeof setup>

const LINE = "I'm building Formstep, so take this with salt."

/** A Reddit draft to Dana's thread in r/n8n, whose rules forbid self-promotion. */
async function draft(t: T): Promise<{ account: Doc<'accounts'>; replyId: Id<'replies'> }> {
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
    const replyId = await ctx.db.insert('replies', {
      accountId: account._id,
      origin: 'search',
      inReplyTo: 't3_abc',
      thread: {
        url: 'https://www.reddit.com/r/n8n/comments/abc/',
        title: 'Send a form from an n8n workflow?',
        text: 'My n8n flow needs one customer to fill in a form.',
        postedAt: Date.now() - 3_600_000,
        author: { handle: 'dana', name: 'dana' },
        reach: 12,
        community: 'n8n',
      },
      discussion: [],
      fit: HEARD_FIT,
      status: 'draft',
      text: 'Use a Wait node. Resume it from the form.',
      operatorAsked: false,
      heardAt: Date.now(),
      writtenAt: Date.now(),
      mock: true,
    })
    return { account, replyId }
  })
}

const turns = (t: T, replyId: Id<'replies'>) => t.query(api.private.draftChat.turns, { replyId })

describe('the draft chat', () => {
  it('answers a message with the draft as the editor held it, and offers a revised draft without changing the reply', async () => {
    const t = setup()
    const asks = vi.spyOn(mockLlm, 'chatAboutDraft')
    const { replyId } = await draft(t)
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Make it shorter.', draft: 'Use a Wait node. Then resume it.' })
    expect((await turns(t, replyId))[0]?.answer).toEqual({ kind: 'waiting' })
    await t.finishAllScheduledFunctions(() => {})

    expect(asks.mock.calls[0]?.[0]).toMatchObject({
      draft: 'Use a Wait node. Then resume it.',
      message: 'Make it shorter.',
      turns: [],
      discussion: [],
      sponsor: { allowed: false },
    })
    const [turn] = await turns(t, replyId)
    expect(turn?.answer).toMatchObject({ kind: 'answered', questions: [], draft: { text: 'Use a Wait node.', problems: [] } })
    expect((await t.run((ctx) => ctx.db.get(replyId)))?.text).toBe('Use a Wait node. Resume it from the form.')
  })

  it('reads the turns before, its brief, and keeps the questions Claude asks back', async () => {
    const t = setup()
    const asks = vi.spyOn(mockLlm, 'chatAboutDraft')
    const { replyId } = await draft(t)
    await t.mutation(api.private.brief.ask, { replyId, draft: 'Use a Wait node.' })
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Make it shorter.', draft: 'Use a Wait node.' })
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Can we mention Formstep?', draft: 'Use a Wait node.' })
    await t.finishAllScheduledFunctions(() => {})

    const second = asks.mock.calls[1]?.[0]
    expect(second?.turns).toEqual([{ operator: 'Make it shorter.', claude: expect.stringContaining('Here is a shorter draft.') }])
    expect(second?.brief).toMatchObject({ verdict: 'post', recommended: 'draft' })
    expect((await turns(t, replyId))[1]?.answer).toMatchObject({
      kind: 'answered',
      questions: ['What does the flow do once the answers come back?'],
    })
  })

  it('takes one message at a time, and another once the last can no longer be answered', async () => {
    vi.useFakeTimers()
    const t = setup()
    const { replyId } = await draft(t)
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Is this within the rules?', draft: 'x' })
    await expect(t.mutation(api.private.draftChat.send, { replyId, message: 'And now?', draft: 'x' })).rejects.toThrow(
      'Claude is still answering your last message'
    )
    vi.advanceTimersByTime(ASK_IN_FLIGHT_MS)
    await t.mutation(api.private.draftChat.send, { replyId, message: 'And now?', draft: 'x' })
    expect(await turns(t, replyId)).toHaveLength(2)
  })

  it('refuses an empty or long message, and one about a draft that left the inbox', async () => {
    const t = setup()
    const { replyId } = await draft(t)
    await expect(t.mutation(api.private.draftChat.send, { replyId, message: '  ', draft: 'x' })).rejects.toThrow('Write what you want')
    await expect(
      t.mutation(api.private.draftChat.send, { replyId, message: 'a'.repeat(DRAFT_CHAT_LIMITS.message + 1), draft: 'x' })
    ).rejects.toThrow(`at most ${DRAFT_CHAT_LIMITS.message} characters`)
    await t.run((ctx) => ctx.db.patch(replyId, { status: 'skipped' }))
    await expect(t.mutation(api.private.draftChat.send, { replyId, message: 'Hi', draft: 'x' })).rejects.toThrow('no longer waits')
  })

  it('keeps a revised draft that still names the sponsor where it may not with its problems, and a failure with why', async () => {
    const t = setup()
    const { replyId } = await draft(t)
    const chat = vi
      .spyOn(mockLlm, 'chatAboutDraft')
      .mockResolvedValue({ message: 'Named it.', questions: [], draft: `${LINE} Formstep does that.` })
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Mention Formstep.', draft: 'x' })
    await t.finishAllScheduledFunctions(() => {})
    expect(chat).toHaveBeenCalledTimes(2)
    expect((await turns(t, replyId))[0]?.answer).toMatchObject({
      draft: { problems: ['Leave Formstep out: r/n8n says no self-promotion.'] },
    })

    chat.mockRejectedValue(new Error('the session went away'))
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Again?', draft: 'x' })
    await t.finishAllScheduledFunctions(() => {})
    expect((await turns(t, replyId))[1]?.answer).toMatchObject({ kind: 'failed', error: 'the session went away' })
  })

  it('is deleted with its account', async () => {
    const t = setup()
    const { account, replyId } = await draft(t)
    await t.mutation(api.private.draftChat.send, { replyId, message: 'Hi', draft: 'x' })
    await t.finishAllScheduledFunctions(() => {})
    await t.mutation(api.private.accounts.remove, { accountId: account._id })
    await t.finishAllScheduledFunctions(() => {})
    expect(await t.run((ctx) => ctx.db.query('draftChatTurns').collect())).toEqual([])
  })
})
