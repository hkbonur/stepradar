import {
  handleOf,
  namesSponsor,
  replyRuleCovers,
  type AccountProposal,
  type ReplyOrigin,
  fitSponsorProfile,
  fitProposedSearches,
  mentionSearch,
  fitProposedAiQuestions,
  fitProposedBacklinkSearches,
  type SponsorProfile,
} from '@stepradar/shared'
import type {
  AiQuestionsBrief,
  BacklinkSearchesBrief,
  BriefAnswer,
  BriefAsk,
  DraftChatAnswer,
  DraftChatAsk,
  LlmProvider,
  ProfileBrief,
  ProposalBrief,
  SearchesBrief,
  ReplyBrief,
  ReplyDraft,
  SwitcherMessageBrief,
  ReplyJudgeBrief,
  ReplyJudgment,
} from './types'

/**
 * A template writer. Deterministic from the brief, so a seeded demo and a
 * test read the same reply twice. It is honest about being a mock.
 *
 * A reply passes on a post one of the account's reply rules covers, read
 * word for word (shared `replyRuleCovers`), unless the operator asked for it;
 * otherwise it answers with a tip, far within any platform's limit.
 */
export const mockLlm: LlmProvider = {
  name: 'mock',
  async writeBacklinkMessage(brief) {
    const { purpose, page, sponsorName, sponsorUrl, affiliateProgram } = brief
    const sayNo = "No worries if it's not a fit. Just let me know and I won't follow up."
    switch (purpose.kind) {
      case 'first': {
        const program =
          affiliateProgram === null
            ? ''
            : `\n\nWe also have an affiliate program if that's something you're interested in: ${affiliateProgram.url}`
        return {
          subject: `A suggestion for "${page.title}"`.slice(0, 80),
          text: `Hi,\n\nI was reading "${page.title}" and think ${sponsorName} could sit there: ${page.where}. I'm building ${sponsorName}. It helps your readers: ${brief.sponsorPitch} Would you consider adding it? ${sponsorUrl}${program}\n\n${sayNo}\n\nBest,`,
        }
      }
      case 'follow_up':
        return {
          subject: null,
          text: `Hi again about "${page.title}". I'm building ${sponsorName}, and it fits your readers: ${brief.sponsorPitch} Would you consider it? ${sayNo}\n\nBest,`,
        }
      case 'ask_back':
        return {
          subject: `${sponsorName} on "${page.title}"`.slice(0, 80),
          text: `Hi,\n\nThanks for having listed ${sponsorName} on "${page.title}". I'm building ${sponsorName}. It no longer shows there: would you put it back? ${sponsorUrl}\n\n${sayNo}\n\nBest,`,
        }
      case 'answer':
        return { subject: null, text: `Thanks for writing back about "${page.title}". Glad to help with what you asked.\n\nBest,` }
    }
  },
  async judgeBacklinkMessage() {
    return { passes: true, fix: '' }
  },
  async writeSwitcherMessage(brief: SwitcherMessageBrief): Promise<string> {
    const { from } = brief
    const disclosure = from.kind === 'account' ? from.affiliationLine : `I'm building ${brief.sponsorName}.`
    return `Hi ${brief.thread.authorName}, I read your post about ${brief.stuckWith.problem}. ${disclosure} ${brief.sponsorName} might help there: ${brief.sponsorPitch} Want to hear more?`
  },
  async writeReply(brief: ReplyBrief): Promise<ReplyDraft> {
    if (!brief.operatorAsked) {
      const rule = brief.memory.rules.find((candidate) => replyRuleCovers(candidate, brief.thread.text))
      if (rule !== undefined) return { kind: 'skip', reason: `My rule "${rule}" covers this post.` }
    }
    return { kind: 'reply', text: `${replyTextFor(brief)}${writesWeak(brief) ? ` ${MOCK_WEAK_REPLY}` : ''}` }
  },
  // The mock passes every reply but one that says it is weak, so a test can drive the judge's send-back.
  async judgeReply(brief: ReplyJudgeBrief): Promise<ReplyJudgment> {
    if (brief.draft.includes(MOCK_WEAK_REPLY)) return { passes: false, note: '', fix: 'Answer the question the thread asks.' }
    return { passes: true, note: 'It answers the thread with a step its author can try.', fix: '' }
  },
  async briefDraft(ask: BriefAsk): Promise<BriefAnswer> {
    return briefFor(ask)
  },
  async chatAboutDraft(ask: DraftChatAsk): Promise<DraftChatAnswer> {
    const revises = /shorter|rewrite|revise|change/i.test(ask.message)
    return {
      message: `${ask.sponsor.why} ${revises ? 'Here is a shorter draft.' : 'The draft answers what the thread asks.'}`,
      questions: ask.message.includes('?') ? ['What does the flow do once the answers come back?'] : [],
      draft: revises ? firstSentence(ask.draft) : null,
    }
  },
  async proposeAccount(brief) {
    return proposalFor(brief)
  },
  async proposeProfile(brief) {
    return profileFor(brief)
  },
  async proposeSearches(brief) {
    return searchesFor(brief)
  },
  async proposeBacklinkSearches(brief) {
    return backlinkSearchesFor(brief)
  },
  async proposeAiQuestions(brief) {
    return aiQuestionsFor(brief)
  },
}

/** Mock backlink searches, deterministic from the profile: the best tools for each term, each competitor's alternatives, then the sponsor's name off its own site. */
function backlinkSearchesFor(brief: BacklinkSearchesBrief): string[] {
  return fitProposedBacklinkSearches([
    ...brief.profile.searchTerms.map((term) => `best ${term} tools`),
    ...brief.profile.competitors.map((competitor) => `${competitor} alternatives`),
    mentionSearch(brief.sponsorName, brief.sponsorUrl),
  ])
}

/** Mock AI questions, deterministic from the profile: the best tool for each term, then an alternative to each competitor. */
function aiQuestionsFor(brief: AiQuestionsBrief): string[] {
  return fitProposedAiQuestions([
    ...brief.profile.searchTerms.map((term) => `What is the best ${term} for a small team?`),
    ...brief.profile.competitors.map((competitor) => `What is a good alternative to ${competitor}?`),
  ])
}

/** Mock searches, deterministic from the profile: someone leaving each competitor, then each term asked for. */
function searchesFor(brief: SearchesBrief): string[] {
  return fitProposedSearches(
    [
      ...brief.profile.competitors.map((competitor) => `"alternative to ${competitor}"`),
      ...brief.profile.searchTerms.map((term) => `"${term}" recommend`),
    ],
    brief.sponsorName
  )
}

/** How a mock reply opens, by where its thread came from. */
const REPLY_OPENINGS: Record<ReplyOrigin, string> = {
  comment: 'Good question.',
  search: 'Been there.',
  ranked: 'Still a good question.',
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

/**
 * A reply in the account's tone: an opening for where the thread came from,
 * then the tip; a thread that asks about the sponsor, or ranks on Google,
 * hears about it where it may.
 */
function replyTextFor(brief: ReplyBrief): string {
  if (brief.mayNameSponsor && (brief.origin === 'ranked' || namesSponsor(brief.thread.text, brief.sponsorName)))
    return `${REPLY_OPENINGS[brief.origin]} ${brief.affiliationLine} ${brief.sponsorName} does that. ${brief.sponsorPitch}`
  return `${REPLY_OPENINGS[brief.origin]} ${REPLY_TIP}`
}

/** A text's first sentence, or the whole text where it has one. */
function firstSentence(text: string): string {
  return text.trim().split(/(?<=[.!?])\s+/)[0] ?? text.trim()
}

/**
 * A mock brief, deterministic from the ask: the thread's first sentence,
 * what the comments say by count, the sponsor's policy as the rules, and two
 * variants cut from the draft, with a third naming the sponsor where it may.
 */
function briefFor(ask: BriefAsk): BriefAnswer {
  const discussion = ask.discussion
  const accepted = discussion?.find((post) => post.accepted)
  const opening = firstSentence(ask.draft)
  return {
    summary: `${ask.thread.author?.name ?? 'The author'} asks: ${firstSentence(ask.thread.title ?? ask.thread.text)}`,
    discussion:
      discussion === null
        ? 'The comments under the thread were not read.'
        : discussion.length === 0
          ? 'Nobody had answered yet.'
          : `${discussion.length} ${discussion.length === 1 ? 'comment' : 'comments'}; ${accepted === undefined ? 'none is accepted' : `${accepted.author}'s is accepted`}.`,
    rules: ask.community === null ? `No rules were read for this community. ${ask.sponsor.why}` : ask.sponsor.why,
    verdict: accepted !== undefined ? 'skip' : namesSponsor(ask.draft, ask.sponsorName) && !ask.sponsor.allowed ? 'post_unnamed' : 'post',
    why: 'The draft answers what the thread asks, and nothing in the comments says it already.',
    variants: [
      { label: 'Short answer', text: opening },
      { label: 'With a question back', text: `${opening} What does the flow do once the answers come back?` },
      ...(ask.sponsor.allowed
        ? [{ label: `Names ${ask.sponsorName}`, text: `${opening} ${ask.affiliationLine} ${ask.sponsorName} does that.` }]
        : []),
    ],
    recommended: 'draft',
    recommendedWhy: 'It answers the question as asked.',
    guidance: ['Read the newest comments before you post.', 'Rewrite it in your own words.'],
  }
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
 * A mock proposal, deterministic from the pitch: the pitch's first telling
 * word is the topic, and the niche and the tone are templates around the
 * topic, the place and the account's handle.
 */
function proposalFor(brief: ProposalBrief): AccountProposal {
  const topicWord = brief.sponsorPitch.split(/[^A-Za-z0-9]+/).find((word) => word.length >= 5 && !SMALL_WORDS.has(word.toLowerCase()))
  const topic = titleCase((topicWord ?? 'craft').toLowerCase())
  return {
    niche: `${topic} questions, for the people who ask them on ${brief.placeName}`,
    tone: [
      `Plain, friendly, specific. ${handleOf(brief)} talks to readers as "you" and shows the fix before explaining it.`,
      'Short sentences. One idea per reply. Admits when a tool is the wrong choice.',
      `Never says "game changer" or "insane". Mentions ${brief.sponsorName} only in its own words, never as an ad read.`,
    ].join(' '),
    affiliationLine: `I'm building ${brief.sponsorName}, so take this with salt.`,
  }
}
