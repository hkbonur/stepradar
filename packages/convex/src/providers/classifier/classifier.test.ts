import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { claudeClassifier } from './claude'
import type { Model, ModelAsk } from '../llm/model'
import { mockClassifier } from './mock'
import type { ClassifyBrief } from './types'

const BRIEF: ClassifyBrief = {
  platform: 'reddit',
  placeName: 'Reddit',
  niche: 'n8n automations',
  audience: 'ops leads',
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
    expect([onTopic, offTopic, comment].map((read) => read?.stuckWith)).toEqual([null, null, null])
  })

  it('reads a found post stuck with a competitor of the profile', async () => {
    const brief = {
      ...BRIEF,
      competitors: ['Jotform'],
      posts: [{ origin: 'search' as const, text: 'Stuck with a Jotform workaround again' }],
    }
    const [read] = await mockClassifier.classify(brief)
    expect(read?.stuckWith).toEqual({ competitor: 'Jotform', problem: 'stuck with Jotform' })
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
    const stuck = { competitor: 'jotform', problem: 'its node rejects an Enterprise domain', quote: 'webhook  retries twice' }
    const named = answering([
      { id: '0', ...READ, stuckWith: stuck },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    const [read] = await claudeClassifier(named.model).classify(brief)
    expect(read?.stuckWith).toEqual({ competitor: 'Jotform', problem: 'its node rejects an Enterprise domain' })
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
      { id: '0', ...READ, stuckWith: { competitor: 'Jotform', problem: 'named in a stack', quote: 'Jotform keeps failing me' } },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    const [read] = await claudeClassifier(unquoted.model).classify(brief)
    expect(read?.stuckWith).toBeNull()
  })
})
