import { foundByListener, namesSponsor, type HeardFit, type HeardIntent, type StuckWith } from '@stepradar/shared'
import type { ClassifierProvider, ClassifyBrief, CommunityStuck, Stuck } from './types'

/** Words too common to say what a post is about. */
const COMMON_WORDS = new Set(['and', 'are', 'for', 'from', 'how', 'into', 'that', 'the', 'this', 'what', 'with', 'you', 'your'])

/** The words a post shares with the account's niche, three letters or more and not common, in any case. */
function sharedWords(text: string, brief: ClassifyBrief): string[] {
  const topic = new Set(
    brief.niche
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 3 && !COMMON_WORDS.has(word))
  )
  return [...new Set(text.toLowerCase().split(/[^a-z0-9]+/))].filter((word) => topic.has(word))
}

function intentOf(text: string): HeardIntent {
  if (/anyone (tried|recommend)|looking for|recommend/i.test(text)) return 'recommendation'
  if (/broke|breaks|fails|failing|hate|why does/i.test(text)) return 'complaint'
  if (text.includes('?')) return 'question'
  return 'discussion'
}

/**
 * A deterministic read: a comment under the account's item is always on
 * topic, since its author spoke to the account; a found post is
 * relevant when it shares a word with the niche, or names the
 * sponsor, which scores highest (ADR 0007). The score grows with the words
 * shared. A comment under a found post counts as its post's words, as a
 * reader who has the problem counts.
 */
function fitOf(post: ClassifyBrief['posts'][number], brief: ClassifyBrief): HeardFit {
  const said = [post.text, ...(post.comments ?? []).map((comment) => comment.text)].join('\n')
  const shared = sharedWords(said, brief)
  const spokenTo = !foundByListener(post.origin)
  const named = namesSponsor(said, brief.sponsorName)
  const relevant = spokenTo || shared.length > 0 || named
  if (!relevant) return { relevant, intent: 'other', replyWorthy: false, score: 0, confidence: 0.8, reason: 'nothing about the niche' }
  return {
    relevant,
    intent: intentOf(said),
    replyWorthy: true,
    score: named ? 0.95 : Math.min(0.9, 0.5 + shared.length * 0.15 + (spokenTo ? 0.2 : 0)),
    confidence: 0.7,
    reason: spokenTo ? 'spoken to the account' : named ? `asks about ${brief.sponsorName}` : `about ${shared.join(', ')}`,
  }
}

/** Words that say an author is stuck with what they use. */
const STUCK = /stuck|workaround|can't|cannot|won't|broke|breaks|fails|failing|hate|limit/i

/** The competitor of the profile a text names while it says its writer is stuck with it. */
function stuckWithIn(text: string, brief: ClassifyBrief): StuckWith | null {
  if (!STUCK.test(text)) return null
  const competitor = brief.competitors.find((name) => namesSponsor(text, name))
  return competitor === undefined ? null : { competitor, problem: `stuck with ${competitor}` }
}

/** Who in a found post is stuck with a competitor: its author first, else the first commenter who says so. */
function stuckOf(post: ClassifyBrief['posts'][number], brief: ClassifyBrief): Stuck | null {
  if (!foundByListener(post.origin)) return null
  const byAuthor = stuckWithIn(post.text, brief)
  if (byAuthor !== null) return { by: 'author', stuckWith: byAuthor }
  for (const [comment, said] of (post.comments ?? []).entries()) {
    const stuckWith = stuckWithIn(said.text, brief)
    if (stuckWith !== null) return { by: 'commenter', comment, stuckWith }
  }
  return null
}

/**
 * An asker on a competitor's own forum who says they are stuck or work
 * around a limit, with the first sentence of theirs that says so; a question
 * with no such words (a how-to, a refund) keeps nobody.
 */
function stuckInCommunity(question: { text: string }, competitor: string): CommunityStuck | null {
  const sentence = question.text.split(/(?<=[.!?])\s+/).find((candidate) => STUCK.test(candidate))
  return sentence === undefined ? null : { problem: `stuck with ${competitor}`, quote: sentence }
}

/** A rule that forbids it ("no self-promotion", "don't advertise"), one that allows it, or neither. */
const FORBIDS = /\b(no|not|don't|do not|never)\b[^.\n]*\b(self[- ]?promotion|advertis\w*|promot\w*)/i
const ALLOWS = /\bself[- ]?promotion\b[^.\n]*\b(allowed|welcome|ok|okay)\b/i

export const mockClassifier: ClassifierProvider = {
  name: 'mock',
  async classify(brief) {
    return brief.posts.map((post) => ({ fit: fitOf(post, brief), stuck: stuckOf(post, brief) }))
  },
  async readCommunity(brief) {
    return brief.questions.map((question) => stuckInCommunity(question, brief.competitor))
  },
  // A site's answer by its plain words: money, a link back, a guest post, a no, a question, else a yes.
  async readSiteAnswer(brief) {
    const text = brief.text.toLowerCase()
    const kind = /\$|fee|price|pay/.test(text)
      ? 'wants_payment'
      : /link back|exchange/.test(text)
        ? 'link_exchange'
        : /guest post/.test(text)
          ? 'guest_post'
          : /\bno\b|not interested|don't write|stop/.test(text)
            ? 'declined'
            : text.includes('?')
              ? 'question'
              : 'agreed'
    return { kind, summary: `They wrote: ${brief.text.slice(0, 80)}` }
  },
  // Each page a list of tools that fits, owned by no rival.
  async readBacklinks(brief) {
    return brief.pages.map(() => ({
      kind: 'tool_list' as const,
      owner: 'An independent reviewer',
      ownerSells: 'nothing' as const,
      fit: 0.8,
      why: 'Small teams choosing a tool to collect what they need from clients.',
      where: 'An entry in the list of tools',
      competitorsNamed: brief.competitors.slice(0, 2),
      updated: null,
      earnsCommissions: false,
      takesNoSubmissions: false,
      selfServe: false,
    }))
  },
  async communityRules(args) {
    if (FORBIDS.test(args.rules)) return { selfPromotion: 'forbidden', reason: 'a rule forbids promotion' }
    if (ALLOWS.test(args.rules)) return { selfPromotion: 'allowed', reason: 'a rule allows self-promotion' }
    return { selfPromotion: 'unknown', reason: 'no rule speaks of promotion' }
  },
}
