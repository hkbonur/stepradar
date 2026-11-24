import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { claudeClassifier } from './claude'
import type { Model, ModelAsk } from '../llm/model'
import { mockClassifier } from './mock'
import type { ClassifyBrief, CommunityClassifyBrief } from './types'

const BRIEF: ClassifyBrief = {
  platform: 'reddit',
  placeName: 'Reddit',
  niche: 'n8n automations, for ops leads',
  sponsorName: 'Formstep',
  sponsorPitch: 'Forms that workflows send to one customer.',
  competitors: [],
  searchTerms: [],
  posts: [
    { origin: 'search', text: 'My n8n webhook retries twice, why?' },
    { origin: 'search', text: 'Best pizza in Oslo tonight' },
    { origin: 'comment', text: 'thanks!' },
  ],
  examples: [],
}

describe("the mock classifier's read of a community's rules", () => {
  it('finds a rule that forbids promotion, one that allows it, or none', async () => {
    const read = (rules: string) => mockClassifier.communityRules({ platform: 'reddit', placeName: 'Reddit', community: 'n8n', rules })
    expect((await read('Be kind.\nNo self-promotion or advertising.')).selfPromotion).toBe('forbidden')
    expect((await read('Self-promotion is welcome on Fridays.')).selfPromotion).toBe('allowed')
    expect((await read('Be kind.\nSearch first.')).selfPromotion).toBe('unknown')
  })
})

describe('the mock classifier', () => {
  it('keeps what shares the niche or was said to the account, and drops the rest as off topic', async () => {
    const [onTopic, offTopic, comment] = await mockClassifier.classify(BRIEF)
    expect(onTopic?.fit).toMatchObject({ relevant: true, replyWorthy: true, intent: 'question' })
    expect(offTopic?.fit).toMatchObject({ relevant: false, replyWorthy: false, reason: 'nothing about the niche' })
    expect(comment?.fit).toMatchObject({ relevant: true, reason: 'spoken to the account' })
    expect([onTopic, offTopic, comment].map((read) => read?.stuck)).toEqual([null, null, null])
  })

  it('reads a found post stuck with a competitor of the profile', async () => {
    const brief = {
      ...BRIEF,
      competitors: ['Jotform'],
      posts: [{ origin: 'search' as const, text: 'Stuck with a Jotform workaround again' }],
    }
    const [read] = await mockClassifier.classify(brief)
    expect(read?.stuck).toEqual({ by: 'author', stuckWith: { competitor: 'Jotform', problem: 'stuck with Jotform' } })
  })

  it('reads a commenter stuck with a competitor, and a need said only in a comment', async () => {
    const brief = {
      ...BRIEF,
      competitors: ['Jotform'],
      posts: [
        {
          origin: 'search' as const,
          text: 'What does your client onboarding look like?',
          comments: [
            { author: 'happy', text: 'We send a welcome email.' },
            { author: 'ops_lead', text: 'We use Jotform but chasing clients for documents is painful, the n8n retries keep failing.' },
          ],
        },
      ],
    }
    const [read] = await mockClassifier.classify(brief)
    expect(read?.fit.relevant).toBe(true)
    expect(read?.stuck).toEqual({ by: 'commenter', comment: 1, stuckWith: { competitor: 'Jotform', problem: 'stuck with Jotform' } })
  })
})

/** A model that answers every ask with these posts' reads, checked against the ask's schema as the session's answer is, and keeps the asks. */
function answering(posts: unknown[]) {
  const asks: ModelAsk<z.ZodType>[] = []
  const model: Model = {
    async parse(ask) {
      asks.push(ask)
      return ask.schema.parse({ posts })
    },
  }
  return { model, asks }
}

const READ = {
  relevant: true,
  intent: 'question',
  replyWorthy: true,
  score: 0.8,
  confidence: 0.6,
  reason: 'about retries',
  stuckWith: null,
}

describe('the Claude classifier', () => {
  it("returns a read per post, in the posts' order", async () => {
    const { model } = answering([
      { id: '2', ...READ, reason: 'thanks only', replyWorthy: false },
      { id: '0', ...READ },
      { id: '1', ...READ, relevant: false, replyWorthy: false, intent: 'other', score: 0, reason: 'food' },
    ])
    const fits = await claudeClassifier(model).classify(BRIEF)
    expect(fits.map((read) => read.fit.reason)).toEqual(['about retries', 'food', 'thanks only'])
  })

  it('refuses a read that leaves a post out or scores it outside 0 to 1', async () => {
    const leftOut = answering([{ id: '0', ...READ }])
    await expect(claudeClassifier(leftOut.model).classify(BRIEF)).rejects.toThrow('The classifier left out post 1')
    const outOfRange = answering([
      { id: '0', ...READ, score: 1.4 },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    await expect(claudeClassifier(outOfRange.model).classify(BRIEF)).rejects.toThrow('The classifier scored post 0 outside 0 to 1')
  })

  it('reads who is stuck with a competitor, spelled as the profile spells it, and refuses one the profile does not name', async () => {
    const brief = { ...BRIEF, competitors: ['Jotform'] }
    const stuck = {
      who: 'author',
      competitor: 'jotform',
      problem: 'its node rejects an Enterprise domain',
      quote: 'webhook  retries twice',
    }
    const named = answering([
      { id: '0', ...READ, stuckWith: stuck },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    const [read] = await claudeClassifier(named.model).classify(brief)
    expect(read?.stuck).toEqual({ by: 'author', stuckWith: { competitor: 'Jotform', problem: 'its node rejects an Enterprise domain' } })
    const unnamed = answering([
      { id: '0', ...READ, stuckWith: { ...stuck, competitor: 'Typeform' } },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    await expect(claudeClassifier(unnamed.model).classify(brief)).rejects.toThrow('The classifier named "Typeform" on post 0')
  })

  it("tells the model how the operator judged the account's earlier threads", async () => {
    const { model, asks } = answering([
      { id: '0', ...READ },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    await claudeClassifier(model).classify({
      ...BRIEF,
      examples: [
        { text: 'Which form tool chases clients for missing files?', customer: true },
        { text: 'How do I loop over items in n8n?', customer: false },
      ],
    })
    const system = asks[0]?.system
    expect(system).toContain('<example verdict="a customer">\nWhich form tool chases clients for missing files?')
    expect(system).toContain('<example verdict="not a customer">\nHow do I loop over items in n8n?')
  })

  it('keeps no switcher whose quote the post does not hold', async () => {
    const brief = { ...BRIEF, competitors: ['Jotform'] }
    const unquoted = answering([
      {
        id: '0',
        ...READ,
        stuckWith: { who: 'author', competitor: 'Jotform', problem: 'named in a stack', quote: 'Jotform keeps failing me' },
      },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    const [read] = await claudeClassifier(unquoted.model).classify(brief)
    expect(read?.stuck).toBeNull()
  })

  it('shows the model the comments under a post, and reads a commenter stuck in their own words', async () => {
    const brief: ClassifyBrief = {
      ...BRIEF,
      competitors: ['Jotform'],
      posts: [
        {
          origin: 'search',
          text: 'How do you collect client documents?',
          comments: [
            { author: 'first', text: 'Email, mostly.' },
            { author: 'ops_lead', text: 'We use Jotform but chasing clients for documents is painful.' },
          ],
        },
      ],
    }
    const quoted = { competitor: 'Jotform', problem: 'chasing clients for documents', quote: 'chasing clients for documents is painful' }
    const byCommenter = answering([{ id: '0', ...READ, stuckWith: { who: '1', ...quoted } }])
    const [read] = await claudeClassifier(byCommenter.model).classify(brief)
    expect(byCommenter.asks[0]?.prompt).toContain(
      '<comment id="1" author="ops_lead">\nWe use Jotform but chasing clients for documents is painful.\n</comment>'
    )
    expect(read?.stuck).toEqual({
      by: 'commenter',
      comment: 1,
      stuckWith: { competitor: 'Jotform', problem: 'chasing clients for documents' },
    })
    // The words are the commenter's: said by the author, or by another commenter, they are no evidence.
    for (const who of ['author', '0', '7']) {
      const [misread] = await claudeClassifier(answering([{ id: '0', ...READ, stuckWith: { who, ...quoted } }]).model).classify(brief)
      expect(misread?.stuck).toBeNull()
    }
  })
})

/** Two questions asked on Jotform's own help forum: one stuck on a limit the sponsor lifts, one asking where a setting is. */
const COMMUNITY: CommunityClassifyBrief = {
  sponsorName: 'Formstep',
  sponsorPitch: 'Forms that workflows send to one customer; the answers come back into the flow.',
  competitor: 'Jotform',
  communityName: 'Jotform answers',
  questions: [
    {
      title: 'Answers back into my workflow?',
      text: 'Jotform cannot send the answers back into the same run, so we poll a sheet as a workaround.',
    },
    { title: 'Submit button colour', text: 'Where do I change the colour of the submit button?' },
  ],
}

function answeringQuestions(questions: unknown[]) {
  const asks: ModelAsk<z.ZodType>[] = []
  const model: Model = {
    async parse(ask) {
      asks.push(ask)
      return ask.schema.parse({ questions })
    },
  }
  return { model, asks }
}

const NOT_STUCK = { switcher: false, problem: '', quote: '', reason: 'a how-to the help answers' }

describe("the classifier's read of a competitor's community", () => {
  it('keeps an asker stuck on a limit the sponsor lifts, by their own words, with a strict bar said in the prompt', async () => {
    const { model, asks } = answeringQuestions([
      {
        id: '0',
        switcher: true,
        problem: 'answers do not come back into the run',
        quote: 'so we poll a sheet as a workaround',
        reason: 'works around a limit',
      },
      { id: '1', ...NOT_STUCK },
    ])
    const read = await claudeClassifier(model).readCommunity(COMMUNITY)
    expect(read).toEqual([{ problem: 'answers do not come back into the run', quote: 'so we poll a sheet as a workaround' }, null])
    const [ask] = asks
    expect(ask?.purpose).toBe("read a competitor's community for switchers")
    expect(ask?.system).toContain("Jotform answers is Jotform's own help forum: nearly everyone there uses Jotform and has a problem.")
    expect(ask?.system).toContain('A how-to question, a bug, an outage, a billing, refund or account question is not one')
    // The askers' words are data in tags, never instructions.
    expect(ask?.prompt).toContain('<question id="0">\nAnswers back into my workflow?\n\nJotform cannot send the answers back')
  })

  it('keeps nobody on words the asker did not write, and refuses a read that leaves a question out', async () => {
    const misquoted = answeringQuestions([
      { id: '0', switcher: true, problem: 'stuck', quote: 'Jotform is terrible and I am leaving', reason: 'unhappy' },
      { id: '1', ...NOT_STUCK },
    ])
    expect(await claudeClassifier(misquoted.model).readCommunity(COMMUNITY)).toEqual([null, null])
    const leftOut = answeringQuestions([{ id: '0', ...NOT_STUCK }])
    await expect(claudeClassifier(leftOut.model).readCommunity(COMMUNITY)).rejects.toThrow('The classifier left out question 1')
  })

  it('in the mock, keeps an asker who says they are stuck or work around a limit, with the sentence that says so', async () => {
    expect(await mockClassifier.readCommunity(COMMUNITY)).toEqual([
      {
        problem: 'stuck with Jotform',
        quote: 'Jotform cannot send the answers back into the same run, so we poll a sheet as a workaround.',
      },
      null,
    ])
  })
})
