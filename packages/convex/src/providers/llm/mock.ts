import {
  POST_LENGTHS,
  namesSponsor,
  replyRuleCovers,
  xLength,
  type Habit,
  type LengthMix,
  type AccountProposal,
  type PostLength,
  type ReplyOrigin,
  type ReplyThread,
  PLATFORM_DRAFT_SHAPES,
  REPLY_LIMITS,
  fitSponsorProfile,
  type SponsorProfile,
} from '@stepradar/shared'
import type {
  AccountPostSample,
  LlmProvider,
  ProfileBrief,
  ProposalBrief,
  ReplyBrief,
  ReplyDraft,
  SwitcherMessageBrief,
  ReplyJudgeBrief,
  ReplyJudgment,
  VoiceBrief,
  VoiceDraft,
} from './types'

/**
 * A template writer. Deterministic from the brief, so a seeded demo and a
 * test read the same reply twice. It is honest about being a mock.
 *
 * A reply passes on a post one of the account's reply rules covers, read
 * word for word (shared `replyRuleCovers`), unless the operator asked for it;
 * otherwise it answers with a tip, fit to its platform's limit. A learned
 * voice is the counted stats in words, in the account's tone.
 */
export const mockLlm: LlmProvider = {
  name: 'mock',
  async writeSwitcherMessage(brief: SwitcherMessageBrief): Promise<string> {
    return `Hi ${brief.thread.authorName}, I read your post about ${brief.stuckWith.problem}. ${brief.affiliationLine} ${brief.sponsorName} might help there: ${brief.sponsorPitch} Want to hear more?`
  },
  async writeReply(brief: ReplyBrief): Promise<ReplyDraft> {
    if (!brief.operatorAsked) {
      const rule = brief.memory.rules.find((candidate) => replyRuleCovers(candidate, brief.thread.text))
      if (rule !== undefined) return { kind: 'skip', reason: `My rule "${rule}" covers this post.` }
    }
    const text = `${replyTextFor(brief)}${writesWeak(brief) ? ` ${MOCK_WEAK_REPLY}` : ''}`
    // Hacker News gets talking points for the operator to write from, not a comment.
    return {
      kind: 'reply',
      text: PLATFORM_DRAFT_SHAPES[brief.platform] === 'points' ? `- ${text}` : fit(text, REPLY_LIMITS[brief.platform]),
    }
  },
  // The mock passes every reply but one that says it is weak, so a test can drive the judge's send-back.
  async judgeReply(brief: ReplyJudgeBrief): Promise<ReplyJudgment> {
    if (brief.draft.includes(MOCK_WEAK_REPLY)) return { passes: false, note: '', fix: 'Answer the question the thread asks.' }
    return { passes: true, note: 'It answers the thread with a step its author can try.', fix: '' }
  },
  async learnVoice(brief: VoiceBrief): Promise<VoiceDraft> {
    const { stats } = brief
    const mostly = LENGTH_WORDS[dominantLength(stats.lengthMix)]
    return {
      language: majorityLanguage([...brief.top, ...brief.newest]),
      summary: `${brief.account.name} mostly writes ${mostly}, in a ${brief.account.tone} tone. Learned from ${stats.sampleSize} of the account's own posts.`,
      traits: [`Mostly ${mostly}`, EMOJI_TRAITS[stats.emoji], HASHTAG_TRAITS[stats.hashtags], `Tone: ${brief.account.tone}`],
    }
  },
  async proposeAccount(brief) {
    return proposalFor(brief)
  },
  async proposeProfile(brief) {
    return profileFor(brief)
  },
}

/** How a mock reply opens, by where its thread came from. */
const REPLY_OPENINGS: Record<ReplyOrigin, (author: ReplyThread['author']) => string> = {
  mention: (author) => (author === null ? 'Thanks for the mention!' : `Thanks for the mention, @${author.handle}!`),
  comment: () => 'Good question.',
  search: () => 'Been there.',
  web: () => 'Been there.',
  pasted: () => 'Been there.',
}

/** The tip the mock answers every thread with. */
const REPLY_TIP = 'Cap the retries, log the last one, and alert on it. The first failure is never the one that hurts.'

/** What the mock judge fails a reply for: the mock writer says it when its thread asks for a weak reply. */
export const MOCK_WEAK_REPLY = 'Hope that helps in some way.'

/** A thread that says so gets a weak mock reply: once, until the judge sends it back, or every time. */
export const MOCK_WEAK_THREADS = { once: '[weak reply once]', always: '[weak reply always]' } as const

function writesWeak(brief: ReplyBrief): boolean {
  if (brief.thread.text.includes(MOCK_WEAK_THREADS.always)) return true
  return brief.thread.text.includes(MOCK_WEAK_THREADS.once) && brief.problems.length === 0
}

/** A reply in the account's voice: an opening for where the thread came from, then the tip; a thread that asks about the sponsor hears about it where it may. */
function replyTextFor(brief: ReplyBrief): string {
  if (brief.mayNameSponsor && namesSponsor(brief.thread.text, brief.sponsorName))
    return `${REPLY_OPENINGS[brief.origin](brief.thread.author)} ${brief.affiliationLine} ${brief.sponsorName} does that. ${brief.sponsorPitch}`
  return `${REPLY_OPENINGS[brief.origin](brief.thread.author)} ${REPLY_TIP}`
}

const LENGTH_WORDS: Record<PostLength, string> = { short: 'one-liners', medium: 'full posts', long: 'threads' }

const EMOJI_TRAITS: Record<Habit, string> = {
  never: 'No emoji',
  rare: 'An emoji now and then, never more than one',
  often: 'Emoji in most posts',
}

const HASHTAG_TRAITS: Record<Habit, string> = {
  never: 'No hashtags',
  rare: 'A hashtag now and then, at the end',
  often: 'Hashtags on most posts',
}

/** The length with the largest share; a tie goes to the shorter one. */
function dominantLength(mix: LengthMix): PostLength {
  let best: PostLength = 'short'
  for (const length of POST_LENGTHS) if (mix[length] > mix[best]) best = length
  return best
}

/** The language most of the posts carry; English when X named none. A tie goes to the language seen first. */
function majorityLanguage(posts: AccountPostSample[]): string {
  const counts = new Map<string, number>()
  for (const post of posts) {
    if (post.lang === null) continue
    counts.set(post.lang, (counts.get(post.lang) ?? 0) + 1)
  }
  let best: { lang: string; count: number } | null = null
  for (const [lang, count] of counts) if (!best || count > best.count) best = { lang, count }
  return best?.lang ?? 'en'
}

/** Drops whole words from the end until the text weighs at most `limit` on X, and marks the cut with an ellipsis. */
function fit(text: string, limit: number): string {
  if (xLength(text) <= limit) return text
  const words = text.split(' ')
  while (words.length > 1 && xLength(`${words.join(' ')}…`) > limit) words.pop()
  return `${words.join(' ')}…`
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'the', 'for', 'of', 'in', 'on', 'to', 'with', 'how', 'your', 'small'])

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

/**
 * A mock profile, deterministic from the pitch: what people use where no
 * product is, and the pitch's first telling words as search terms. It reads
 * no page.
 */
function profileFor(brief: ProfileBrief): SponsorProfile {
  const words = brief.sponsorPitch
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 5 && !SMALL_WORDS.has(word))
  return fitSponsorProfile(
    {
      competitors: ['Spreadsheets', 'Email threads'],
      searchTerms: words.slice(0, 3),
    },
    brief.sponsorName
  )
}

/**
 * A mock proposal, deterministic from the niche: the niche's first real word
 * is the topic, and the pillars, bio and bible are templates around the
 * topic, the audience and the account's name.
 */
function proposalFor(brief: ProposalBrief): AccountProposal {
  const words = brief.niche.split(/[^A-Za-z0-9]+/).filter((word) => word.length > 0)
  const topicWord = words.find((word) => !SMALL_WORDS.has(word.toLowerCase())) ?? words[0] ?? 'Craft'
  const topic = titleCase(topicWord)
  return {
    tone: 'plain, friendly, specific',
    pillars: [`${topic} how-tos`, `${topic} mistakes and fixes`, `${topic} questions answered`],
    bio: `${topic} for ${brief.audience}, one short answer at a time.`,
    affiliationLine: `I'm building ${brief.sponsorName}, so take this with salt.`,
    bible: [
      `${brief.name} talks to ${brief.audience} as "you" and shows the fix before explaining it.`,
      'Short sentences. One idea per reply. Admits when a tool is the wrong choice.',
      `Never says "game changer" or "insane". Mentions ${brief.sponsorName} only in its own words, never as an ad read.`,
    ].join(' '),
  }
}
