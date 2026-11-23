import { afterEach, describe, expect, it, vi } from 'vitest'
import { CLASSIFIER_MODEL, anthropicClassifier } from './anthropic'
import { anthropicModel } from '../llm/model'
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
    { origin: 'mention', text: 'thanks!' },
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
    const [onTopic, offTopic, mention] = await mockClassifier.classify(BRIEF)
    expect(onTopic?.fit).toMatchObject({ relevant: true, replyWorthy: true, intent: 'question' })
    expect(offTopic?.fit).toMatchObject({ relevant: false, replyWorthy: false, reason: 'nothing about the niche' })
    expect(mention?.fit).toMatchObject({ relevant: true, reason: 'spoken to the account' })
    expect([onTopic, offTopic, mention].map((read) => read?.stuckWith)).toEqual([null, null, null])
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

/** The Messages API's answer: the structured output as the model's text. */
function stubAnthropic(posts: unknown[]) {
  const fetch = vi.fn(
    async (_input: string | URL | Request, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: 'claude-haiku-5-5',
          content: [{ type: 'text', text: JSON.stringify({ posts }) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 10 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
  )
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** The operator's Anthropic key, as the Providers page stores it (core/keys.ts). */
const KEYS = { ANTHROPIC_API_KEY: 'test-key' }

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
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("asks Haiku at low effort and returns a read per post, in the posts' order", async () => {
    const fetch = stubAnthropic([
      { id: '2', ...READ, reason: 'thanks only', replyWorthy: false },
      { id: '0', ...READ },
      { id: '1', ...READ, relevant: false, replyWorthy: false, intent: 'other', score: 0, reason: 'food' },
    ])
    const fits = await anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify(BRIEF)
    expect(fits.map((read) => read.fit.reason)).toEqual(['about retries', 'food', 'thanks only'])
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))
    expect(body).toMatchObject({ model: 'claude-haiku-5-5', output_config: { effort: 'low' } })
  })

  it('refuses a read that leaves a post out or scores it outside 0 to 1', async () => {
    stubAnthropic([{ id: '0', ...READ }])
    await expect(anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify(BRIEF)).rejects.toThrow(
      'The classifier left out post 1'
    )
    stubAnthropic([
      { id: '0', ...READ, score: 1.4 },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    await expect(anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify(BRIEF)).rejects.toThrow(
      'The classifier scored post 0 outside 0 to 1'
    )
  })

  it('reads who is stuck with a competitor, spelled as the profile spells it, and refuses one the profile does not name', async () => {
    const brief = { ...BRIEF, competitors: ['Jotform'] }
    const stuck = { competitor: 'jotform', problem: 'its node rejects an Enterprise domain', quote: 'webhook  retries twice' }
    stubAnthropic([
      { id: '0', ...READ, stuckWith: stuck },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    const [read] = await anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify(brief)
    expect(read?.stuckWith).toEqual({ competitor: 'Jotform', problem: 'its node rejects an Enterprise domain' })
    stubAnthropic([
      { id: '0', ...READ, stuckWith: { ...stuck, competitor: 'Typeform' } },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    await expect(anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify(brief)).rejects.toThrow(
      'The classifier named "Typeform" on post 0'
    )
  })

  it("tells Haiku how the operator judged the account's earlier threads", async () => {
    const fetch = stubAnthropic([
      { id: '0', ...READ },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    await anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify({
      ...BRIEF,
      examples: [
        { text: 'Which form tool chases clients for missing files?', customer: true },
        { text: 'How do I loop over items in n8n?', customer: false },
      ],
    })
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))
    const system = body.system[0].text
    expect(system).toContain('<example verdict="a customer">\nWhich form tool chases clients for missing files?')
    expect(system).toContain('<example verdict="not a customer">\nHow do I loop over items in n8n?')
  })

  it('keeps no switcher whose quote the post does not hold', async () => {
    const brief = { ...BRIEF, competitors: ['Jotform'] }
    stubAnthropic([
      { id: '0', ...READ, stuckWith: { competitor: 'Jotform', problem: 'named in a stack', quote: 'Jotform keeps failing me' } },
      { id: '1', ...READ },
      { id: '2', ...READ },
    ])
    const [read] = await anthropicClassifier(anthropicModel(KEYS, CLASSIFIER_MODEL)).classify(brief)
    expect(read?.stuckWith).toBeNull()
  })
})
