import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { claudeLlm } from './claude'
import type { Model, ModelAsk } from './model'
import type { BriefAsk, DraftChatAsk, ReplyBrief } from './types'

/** A model that records what it was asked and answers with `output`, checked against the ask's schema as the session's is. */
function recording(output: unknown): { model: Model; asks: ModelAsk<z.ZodType>[] } {
  const asks: ModelAsk<z.ZodType>[] = []
  return {
    asks,
    model: {
      async parse(ask) {
        asks.push(ask)
        return ask.schema.parse(output)
      },
    },
  }
}

const ASK: BriefAsk = {
  account: { handle: 'ada_automates', platform: 'reddit', placeName: 'Reddit', niche: 'n8n for agencies', tone: 'Dry and direct.' },
  platform: 'reddit',
  google: null,
  thread: {
    url: 'https://www.reddit.com/r/n8n/comments/abc/',
    title: 'Send a form from a workflow?',
    text: 'My flow needs one customer to fill in a form and wait for it.',
    postedAt: 0,
    author: { handle: 'dana', name: 'dana' },
    reach: 12,
    community: 'n8n',
  },
  discussion: [{ author: 'opsjoe', text: 'A Wait node with a webhook does it.', accepted: false }],
  community: { name: 'n8n', rules: '1. No self-promotion.' },
  sponsorName: 'Formstep',
  sponsorPitch: 'Forms that workflows send to one customer.',
  affiliationLine: "I'm building Formstep, so take this with salt.",
  sponsor: { allowed: false, why: 'r/n8n says no self-promotion, so a reply here never names Formstep.' },
  memory: { rules: ['never name a client'], facts: [] },
  draft: 'Use a Wait node and resume it from the form.',
  problems: [],
}

const BRIEF_OUTPUT = {
  summary: 'Dana wants a customer to fill a form mid flow.',
  discussion: 'opsjoe suggested a Wait node; nobody says it is solved.',
  rules: 'No self-promotion, so leave Formstep out.',
  verdict: 'post_unnamed',
  why: 'The draft answers it, and the rules forbid naming the product.',
  variants: [
    { label: ' Short answer ', text: 'A Wait node resumed by the form. ' },
    { label: 'With a question back', text: 'Which form tool do you use today?' },
  ],
  recommended: 'Short answer',
  recommendedWhy: 'It is the fix in one line.',
  guidance: ['Check the newest comments.', 'Say it in your words.'],
}

describe('the brief, asked of the session', () => {
  it('carries the thread, its comments, its rules and whether the sponsor may be named, and reads the answer back', async () => {
    const { model, asks } = recording(BRIEF_OUTPUT)
    const answer = await claudeLlm(model).briefDraft(ASK)
    const prompt = asks[0]?.prompt ?? ''
    expect(asks[0]?.purpose).toBe('brief the operator on a reply draft')
    expect(prompt).toContain('My flow needs one customer to fill in a form')
    expect(prompt).toContain('opsjoe: A Wait node with a webhook does it.')
    expect(prompt).toContain('1. No self-promotion.')
    expect(prompt).toContain('Naming Formstep in a reply here: not allowed. r/n8n says no self-promotion')
    expect(prompt).toContain('never name a client')
    expect(prompt).toContain('<draft>\nUse a Wait node and resume it from the form.\n</draft>')
    expect(prompt).toContain('None names Formstep.')
    expect(answer.variants[0]).toEqual({ label: 'Short answer', text: 'A Wait node resumed by the form.' })
    expect(answer).toMatchObject({ verdict: 'post_unnamed', recommended: 'Short answer' })
  })

  it('says the comments were not read where nothing read them', async () => {
    const { model, asks } = recording(BRIEF_OUTPUT)
    await claudeLlm(model).briefDraft({ ...ASK, discussion: null, community: null })
    expect(asks[0]?.prompt).toContain('The comments under the thread were not read')
    expect(asks[0]?.prompt).toContain("No rules were read for the thread's community.")
  })

  it('refuses an answer with one variant only, or a call it does not know', async () => {
    await expect(claudeLlm(recording({ ...BRIEF_OUTPUT, variants: [BRIEF_OUTPUT.variants[0]] }).model).briefDraft(ASK)).rejects.toThrow()
    await expect(claudeLlm(recording({ ...BRIEF_OUTPUT, verdict: 'maybe' }).model).briefDraft(ASK)).rejects.toThrow()
  })
})

describe('the draft chat, asked of the session', () => {
  const CHAT: DraftChatAsk = {
    ...ASK,
    brief: null,
    turns: [{ operator: 'Can we mention Formstep?', claude: 'Not here: the rules forbid it.' }],
    message: 'Make it shorter.',
  }

  it('carries the conversation so far and the message, and takes no draft as none', async () => {
    const { model, asks } = recording({ message: 'Here it is.', questions: [' Which tool today? ', ''], draft: '  ' })
    const answer = await claudeLlm(model).chatAboutDraft(CHAT)
    expect(asks[0]?.prompt).toContain('Operator: Can we mention Formstep?\nYou: Not here: the rules forbid it.')
    expect(asks[0]?.prompt).toContain('<operator>\nMake it shorter.\n</operator>')
    expect(answer).toEqual({ message: 'Here it is.', questions: ['Which tool today?'], draft: null })
  })
})

describe('the writer, asked of the session', () => {
  const REPLY: ReplyBrief = {
    account: ASK.account,
    platform: 'reddit',
    origin: 'search',
    google: null,
    thread: { ...ASK.thread, title: 'Form that turns into a signed PDF?', text: 'Tally, or a form tool plus a signing tool?' },
    sponsorName: 'Formstep',
    sponsorPitch: ASK.sponsorPitch,
    affiliationLine: ASK.affiliationLine,
    mayNameSponsor: false,
    names: null,
    community: ASK.community,
    operatorAsked: false,
    memory: ASK.memory,
    guide: 'Help first.',
    posted: [],
    discussion: [{ author: 'opsjoe', text: 'Either an all-in-one tool or Tally plus a signing tool works.', accepted: false }],
    problems: [],
  }
  const written = async (brief: ReplyBrief) => {
    const { model, asks } = recording({ skip: false, reason: '', text: 'Pick the one that signs in place.' })
    await claudeLlm(model).writeReply(brief)
    return asks[0]?.prompt ?? ''
  }

  it('passes on a found thread only where a rule forbids an answer or the author settled it, and helps them choose among options', async () => {
    const prompt = await written(REPLY)
    expect(prompt).toContain("only when one of your rules or the community's rules says not to answer it")
    expect(prompt).toContain('they accepted an answer, or said it is solved')
    expect(prompt).toContain("A thread that lists options without settling the author's choice is not settled")
    expect(prompt).toContain('help the author choose among the options it gives, for their case')
    expect(prompt).not.toContain('nothing worth adding')
    expect(prompt).not.toContain('you have nothing to add, pass on the thread')
  })

  it('still passes under a comment when it has nothing worth adding', async () => {
    const prompt = await written({ ...REPLY, origin: 'comment' })
    expect(prompt).toContain('when one of your rules says not to answer it, or when you have nothing worth adding')
    expect(prompt).toContain('When it is already answered well and you have nothing to add, pass on the thread.')
    expect(prompt).not.toContain('The listener kept this thread')
  })

  it('answers what the operator asked for', async () => {
    const prompt = await written({ ...REPLY, operatorAsked: true })
    expect(prompt).toContain('Your operator asked you to answer this thread, so answer it: skip is false.')
    expect(prompt).not.toContain('Pass on it')
  })
})
