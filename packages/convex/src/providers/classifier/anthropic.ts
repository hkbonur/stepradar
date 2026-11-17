import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { HEARD_INTENTS, SELF_PROMOTION, communityLabel, profileCompetitor, quotedIn } from '@stepradar/shared'
import { z } from 'zod'
import type { ProviderKeys } from '../../core/keys'
import { anthropicClient } from '../llm/anthropic'
import type { ClassifiedPost, ClassifierProvider, ClassifyBrief } from './types'

/** The fastest, cheapest model: the classifier reads every post the listener hears. */
const MODEL = 'claude-haiku-5-5'

/** How many posts one request reads. */
const BATCH = 10

// Structured outputs drop numeric bounds from the schema they send, so the 0 to 1 range is said in the prompt and checked after parsing.
const fitsSchema = z.object({
  posts: z.array(
    z.object({
      id: z.string(),
      relevant: z.boolean(),
      intent: z.enum(HEARD_INTENTS),
      replyWorthy: z.boolean(),
      score: z.number(),
      confidence: z.number(),
      reason: z.string(),
      stuckWith: z.object({ competitor: z.string(), problem: z.string(), quote: z.string() }).nullable(),
    })
  ),
})

function system(brief: ClassifyBrief): string {
  return [
    `You sort posts on ${brief.placeName} for the people behind ${brief.sponsorName}: ${brief.sponsorPitch}`,
    `Their operator answers by hand, as themselves, to be there when someone who could use ${brief.sponsorName} asks. You only sort.`,
    `The niche: ${brief.niche}.${brief.audience ? ` The people ${brief.sponsorName} is for: ${brief.audience}.` : ''}`,
    `Its pillars: ${brief.pillars.join('; ')}.`,
    brief.competitors.length > 0
      ? `People compare ${brief.sponsorName} with: ${brief.competitors.join(', ')}. Someone who asks for, weighs, recommends or struggles with one of these has the problem ${brief.sponsorName} solves. A post that only lists one among many tools, an advert or a job post does not.`
      : '',
    brief.searchTerms.length > 0 ? `People call what ${brief.sponsorName} does: ${brief.searchTerms.join('; ')}.` : '',
    `A post that names ${brief.sponsorName} itself is the likeliest customer of all: score it 0.9 or more unless it is an advert or its author already works on ${brief.sponsorName}.`,
    'Each post has an origin. "search" or "web": the listener found it, on the platform or on the web; nobody spoke to the account. "comment", "mention", "pasted": someone spoke to the account, or the operator picked the post.',
    'For each post return, under its id:',
    `- relevant: for a "search" or "web" post, whether its author, or the people reading it, has the problem ${brief.sponsorName} solves now: asking for a tool, weighing one, stuck with a competitor or a workaround. A post that is only about the niche (a how-to on another product, news, a showcase, a discussion among practitioners) is not. For any other origin, whether it is about the niche at all.`,
    `- intent: what its author wants, one of ${HEARD_INTENTS.join(', ')}.`,
    '- replyWorthy: whether an answer from this account would help its author, not only agree or advertise.',
    `- score: from 0 to 1, how likely its author is to need ${brief.sponsorName}. 0.6 or more only when the post shows the need itself.`,
    "A post that offers its author's services, hires, or answers a job ad is never relevant, whatever tools it names.",
    '- confidence: from 0 to 1, how sure you are of the above.',
    `- reason: a few words on why, naming the need you read (for example "wants an alternative to the tool it names, for one thing it lacks").`,
    brief.competitors.length > 0
      ? `- stuckWith: when its author uses one of ${brief.competitors.join(', ')} and is stuck, unhappy or working around a limit of it, whatever the post asks for: that product's name exactly as written here, what they are stuck on in a few words, and quote: the author's own words that show they are stuck, copied exactly from the post, at most 25 words. A product named in a list of tools, in a job ad or in an offer of services is not someone stuck with it: null. Otherwise null.`
      : '- stuckWith: null.',
    ...examplesSaid(brief.examples),
  ]
    .filter(Boolean)
    .join('\n')
}

/** The operator's own verdicts on the account's earlier found threads, which outweigh the rules above where they differ. */
function examplesSaid(examples: ClassifyBrief['examples']): string[] {
  if (examples.length === 0) return []
  return [
    'How the operator judged earlier found threads here. Where they differ from the rules above, follow the operator:',
    ...examples.map((example) => `<example verdict="${example.customer ? 'a customer' : 'not a customer'}">\n${example.text}\n</example>`),
  ]
}

async function classifyBatch(keys: ProviderKeys, brief: ClassifyBrief, posts: ClassifyBrief['posts']): Promise<ClassifiedPost[]> {
  const response = await anthropicClient(keys).messages.parse({
    model: MODEL,
    max_tokens: 4000,
    output_config: { effort: 'low', format: zodOutputFormat(fitsSchema) },
    system: [{ type: 'text', text: system(brief), cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content: posts.map((post, index) => `<post id="${index}" origin="${post.origin}">\n${post.text}\n</post>`).join('\n\n'),
      },
    ],
  })
  if (response.stop_reason === 'refusal') throw new Error('The classifier declined these posts')
  if (!response.parsed_output) throw new Error('The classifier returned no parseable answer')
  const byId = new Map(response.parsed_output.posts.map((fit) => [fit.id, fit]))
  return posts.map((post, index) => {
    const fit = byId.get(String(index))
    if (!fit) throw new Error(`The classifier left out post ${index}`)
    if (!inUnit(fit.score) || !inUnit(fit.confidence)) throw new Error(`The classifier scored post ${index} outside 0 to 1`)
    const { id: _id, stuckWith, ...read } = fit
    if (stuckWith === null) return { fit: read, stuckWith: null }
    const competitor = profileCompetitor(stuckWith.competitor, brief.competitors)
    if (competitor === null)
      throw new Error(`The classifier named "${stuckWith.competitor}" on post ${index}, which the product profile does not`)
    // Words the post does not hold are no evidence: the thread is read without a switcher rather than failing the pass.
    if (!quotedIn(post.text, stuckWith.quote)) return { fit: read, stuckWith: null }
    return { fit: read, stuckWith: { competitor, problem: stuckWith.problem } }
  })
}

function inUnit(value: number): boolean {
  return value >= 0 && value <= 1
}

const rulesReadSchema = z.object({ selfPromotion: z.enum(SELF_PROMOTION), reason: z.string() })

/** Claude Haiku on the operator's key. */
export function anthropicClassifier(keys: ProviderKeys): ClassifierProvider {
  return {
    name: 'anthropic',
    async communityRules(args) {
      const response = await anthropicClient(keys).messages.parse({
        model: MODEL,
        max_tokens: 1000,
        output_config: { effort: 'low', format: zodOutputFormat(rulesReadSchema) },
        messages: [
          {
            role: 'user',
            content: [
              `These are the rules of ${communityLabel(args.platform, args.community)} on ${args.placeName}.`,
              `<rules>\n${args.rules}\n</rules>`,
              'May someone who builds a product name it in a helpful answer there, saying they build it? selfPromotion is allowed when the rules permit it, forbidden when they forbid self-promotion or advertising, unknown when they say nothing about it. The reason is a few words.',
            ].join('\n\n'),
          },
        ],
      })
      if (response.stop_reason === 'refusal') throw new Error('The classifier declined these rules')
      if (!response.parsed_output) throw new Error('The classifier returned no parseable read of the rules')
      return response.parsed_output
    },
    async classify(brief) {
      const read: ClassifiedPost[] = []
      for (let start = 0; start < brief.posts.length; start += BATCH) {
        read.push(...(await classifyBatch(keys, brief, brief.posts.slice(start, start + BATCH))))
      }
      return read
    },
  }
}
