import { describe, expect, it } from 'vitest'
import {
  DRAFT_STALE_MS,
  MATCH_WINDOW_MS,
  OPENED_DRAFT_STALE_MS,
  asksForLink,
  asksAboutSponsor,
  draftRank,
  staleAt,
  REPLY_FRESH_MS,
  FORUM_SEARCH_FRESH_MS,
  heardVerdict,
  namesSponsor,
  replyProblems,
  replyRuleCovers,
  replyRuleOf,
  type HeardThread,
  fitVerdict,
  DISCUSSION_KEPT,
  keptDiscussion,
} from './replies'

const NOW = Date.UTC(2026, 9, 13, 12)
const HOUR = 3_600_000

function heard(overrides: Partial<HeardThread> = {}): HeardThread {
  return {
    origin: 'search',
    externalId: 't3_1840',
    title: 'n8n tutorials',
    text: 'What is your go-to setup for n8n tutorials?',
    url: 'https://www.reddit.com/r/n8n/comments/1840/n8n_tutorials/',
    postedAt: NOW - HOUR,
    author: { handle: 'dana_automates', name: 'dana_automates' },
    reach: 124,
    community: 'n8n',
    ...overrides,
  }
}

const CONTEXT = { platform: 'reddit' as const, accountHandle: 'ada_builds', answered: new Set<string>(), now: NOW }

describe('what the listener keeps', () => {
  it('keeps a recent post', () => {
    expect(heardVerdict(heard(), CONTEXT)).toEqual({ kind: 'keep' })
  })

  it("drops the account's own items, answered posts and old posts", () => {
    expect(heardVerdict(heard({ author: { handle: '@Ada_Builds', name: 'Ada' } }), CONTEXT).kind).toBe('drop')
    expect(heardVerdict(heard(), { ...CONTEXT, answered: new Set(['t3_1840']) }).kind).toBe('drop')
    expect(heardVerdict(heard({ postedAt: NOW - REPLY_FRESH_MS.search - 1 }), CONTEXT).kind).toBe('drop')
  })

  it('keeps a found post with little reach: a customer is a customer (ADR 0007)', () => {
    expect(heardVerdict(heard({ author: { handle: 'tomtries', name: 'Tom' }, reach: 40 }), CONTEXT)).toEqual({ kind: 'keep' })
  })

  it('keeps a forum topic for three days, where a found post elsewhere goes cold in hours', () => {
    const forum = { ...CONTEXT, platform: 'forum' as const }
    expect(heardVerdict(heard({ postedAt: NOW - 2 * 24 * HOUR }), forum)).toEqual({ kind: 'keep' })
    expect(heardVerdict(heard({ postedAt: NOW - FORUM_SEARCH_FRESH_MS - 1 }), forum).kind).toBe('drop')
  })

  it('keeps a comment with no reach, and for longer than a found post', () => {
    const comment = heard({ origin: 'comment', author: { handle: 'tomtries', name: 'tomtries' }, reach: null, postedAt: NOW - 20 * HOUR })
    expect(heardVerdict(comment, CONTEXT)).toEqual({ kind: 'keep' })
  })

  it("keeps a stranger's post naming the sponsor for the writer (ADR 0007)", () => {
    expect(heardVerdict(heard({ text: "Has anyone tried formstep's forms?" }), CONTEXT)).toEqual({ kind: 'keep' })
    expect(namesSponsor("Has anyone tried formstep's forms?", 'Formstep')).toBe(true)
    expect(namesSponsor('Formsteps are hard', 'Formstep')).toBe(false)
    expect(DRAFT_STALE_MS).toBeGreaterThan(REPLY_FRESH_MS.search)
  })
})

describe('what a reply may say', () => {
  it('holds a reply to its platform: Reddit takes a long reply with a link, a forum a longer one', () => {
    expect(replyProblems('Cap the retries and alert on the last one.', 'reddit')).toEqual([])
    expect(replyProblems('  ', 'reddit')).toEqual(['Write the reply.'])
    expect(replyProblems(`${'a'.repeat(900)} https://example.com`, 'reddit')).toEqual([])
    expect(replyProblems('a'.repeat(10_001), 'reddit')).toEqual(['A reply on Reddit is at most 10000 characters; this one is 10001.'])
    expect(replyProblems('a'.repeat(10_001), 'forum')).toEqual([])
  })
})

describe('reply rules', () => {
  it('reads what a never and an only rule cover', () => {
    expect(replyRuleOf('Never reply to politics.')).toEqual({ kind: 'never', words: ['politic'] })
    expect(replyRuleOf('Only reply to people building agents.')).toEqual({ kind: 'only', words: ['building', 'agent'] })
    expect(replyRuleOf('Never open with a question.')).toBeNull()
  })

  it('passes on a post a never rule names and a post an only rule does not', () => {
    expect(replyRuleCovers('Never reply to politics.', 'Politics aside, the new AI bill could change n8n.')).toBe(true)
    expect(replyRuleCovers('Never reply to politics.', 'What is your go-to n8n setup?')).toBe(false)
    expect(replyRuleCovers('Only reply to people building agents.', 'Is n8n still worth learning, or is it all agents now?')).toBe(false)
    expect(replyRuleCovers('Only reply to people building agents.', 'What is your go-to n8n setup?')).toBe(true)
  })
})

describe('fitVerdict', () => {
  const fit = { relevant: true, intent: 'question' as const, replyWorthy: true, score: 0.8, confidence: 0.7, reason: 'about retries' }
  it("keeps a post on topic and worth an answer, and drops the rest with the classifier's reason", () => {
    expect(fitVerdict(fit, 'search', false)).toEqual({ kind: 'keep' })
    expect(fitVerdict({ ...fit, intent: 'recommendation' }, 'search', false)).toEqual({ kind: 'keep' })
    expect(fitVerdict({ ...fit, intent: 'complaint' }, 'search', false)).toEqual({ kind: 'keep' })
    // A found thread that fits loosely gets no draft; what is said to the account is answered whatever it scores.
    expect(fitVerdict({ ...fit, score: 0.45, reason: 'lead enrichment' }, 'search', false)).toEqual({
      kind: 'drop',
      reason: 'a loose fit: lead enrichment',
    })
    expect(fitVerdict({ ...fit, score: 0.45 }, 'comment', false)).toEqual({ kind: 'keep' })
    expect(fitVerdict({ ...fit, relevant: false, reason: 'a how-to on another tool' }, 'search', false)).toEqual({
      kind: 'drop',
      reason: 'no customer: a how-to on another tool',
    })
    expect(fitVerdict({ ...fit, relevant: false, reason: 'food' }, 'comment', false)).toEqual({ kind: 'drop', reason: 'off topic: food' })
    expect(fitVerdict({ ...fit, replyWorthy: false, reason: 'thanks only' }, 'search', false)).toEqual({
      kind: 'drop',
      reason: 'nothing worth saying back: thanks only',
    })
  })

  it('keeps a found thread that asks about the sponsor whatever the classifier read (ADR 0007)', () => {
    const doubted = { ...fit, relevant: false, intent: 'discussion' as const, replyWorthy: false, score: 0.2 }
    expect(fitVerdict(doubted, 'search', true)).toEqual({ kind: 'keep' })
    expect(asksAboutSponsor({ title: 'Formstep or Tally?', text: 'Which one for intake?' }, 'Formstep')).toBe(true)
    expect(asksAboutSponsor({ title: null, text: 'Which form tool for intake?' }, 'Formstep')).toBe(false)
  })

  it('drops a found discussion that asks for nothing, and answers one said to the account (ADR 0007)', () => {
    expect(fitVerdict({ ...fit, intent: 'discussion', reason: 'a showcase' }, 'search', false)).toEqual({
      kind: 'drop',
      reason: 'asks for nothing (discussion): a showcase',
    })
    expect(fitVerdict({ ...fit, intent: 'other' }, 'search', false).kind).toBe('drop')
    expect(fitVerdict({ ...fit, intent: 'discussion' }, 'comment', false)).toEqual({ kind: 'keep' })
  })
})

describe('a post that offers or seeks work', () => {
  it('is dropped before the classifier, by its words or by where it was posted', () => {
    const forHire = heard({ title: '[For Hire] Airtable + Make automation agency', text: 'Fixed-price builds.' })
    const inJobs = heard({ community: 'Hire Help', text: 'Is this project still available? I work with Make and Tally.' })
    const hiring = heard({ text: "We're hiring an automation engineer who knows Typeform." })
    for (const post of [forHire, inJobs, hiring]) {
      expect(heardVerdict(post, CONTEXT)).toEqual({ kind: 'drop', reason: 'offers or seeks work, not a tool' })
    }
  })

  it('keeps a customer who asks for help, and a comment whatever it says', () => {
    expect(heardVerdict(heard({ text: 'Looking for a Typeform alternative that chases clients for documents' }), CONTEXT)).toEqual({
      kind: 'keep',
    })
    expect(heardVerdict(heard({ origin: 'comment', text: '[For Hire] forms expert' }), CONTEXT)).toEqual({ kind: 'keep' })
  })
})

describe('reach', () => {
  it('drops no Reddit thread for its score', () => {
    expect(heardVerdict(heard({ reach: 3 }), CONTEXT)).toEqual({ kind: 'keep' })
  })
})

describe('a draft that waits', () => {
  const written = {
    status: 'draft' as const,
    origin: 'search' as const,
    thread: { postedAt: NOW - 3 * HOUR },
    heardAt: NOW - 2 * HOUR,
    writtenAt: NOW - HOUR,
  }

  it('goes stale a day after it was written, or a week after the operator opened it', () => {
    expect(staleAt(written, 'reddit')).toBe(NOW - HOUR + DRAFT_STALE_MS)
    expect(staleAt({ ...written, writtenAt: undefined, heardAt: NOW }, 'reddit')).toBe(NOW + DRAFT_STALE_MS)
    expect(staleAt({ ...written, openedAt: NOW }, 'reddit')).toBe(NOW + OPENED_DRAFT_STALE_MS)
  })

  it('keeps a forum topic draft while the topic still takes answers, and one with no posting time a day', () => {
    expect(staleAt(written, 'forum')).toBe(NOW - 3 * HOUR + FORUM_SEARCH_FRESH_MS)
    expect(staleAt({ ...written, thread: { postedAt: NOW - 70 * HOUR } }, 'forum')).toBe(NOW - HOUR + DRAFT_STALE_MS)
    expect(staleAt({ ...written, thread: { postedAt: null } }, 'forum')).toBe(NOW - HOUR + DRAFT_STALE_MS)
  })

  it('asks for its link two days after the operator opened it, while it waits', () => {
    expect(asksForLink(written, NOW)).toBe(false)
    expect(asksForLink({ ...written, openedAt: NOW }, NOW + MATCH_WINDOW_MS)).toBe(false)
    expect(asksForLink({ ...written, openedAt: NOW }, NOW + MATCH_WINDOW_MS + 1)).toBe(true)
    expect(asksForLink({ ...written, status: 'posted', openedAt: NOW }, NOW + MATCH_WINDOW_MS + 1)).toBe(false)
  })
})

describe('draftRank', () => {
  const fit = { relevant: true, intent: 'question' as const, replyWorthy: true, score: 0.8, confidence: 0.7, reason: 'about retries' }

  it('ranks a draft by its fit, weighed by the freshness left in its thread, and one with no posting time by its fit alone', () => {
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW } }, 'reddit', NOW)).toBe(0.8)
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW - REPLY_FRESH_MS.search / 2 } }, 'reddit', NOW)).toBeCloseTo(0.4)
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW - 2 * REPLY_FRESH_MS.search } }, 'reddit', NOW)).toBe(0)
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: null } }, 'reddit', NOW)).toBe(0.8)
    // A forum topic keeps its freshness for days.
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW - FORUM_SEARCH_FRESH_MS / 2 } }, 'forum', NOW)).toBeCloseTo(0.4)
  })
})

describe('the discussion a reply keeps', () => {
  it('keeps the first posts, each cut to its length with an ellipsis', () => {
    const long = 'x'.repeat(DISCUSSION_KEPT.chars + 20)
    const posts = Array.from({ length: DISCUSSION_KEPT.posts + 3 }, (_, index) => ({
      author: `u${index}`,
      text: index === 0 ? long : 'short',
      accepted: index === 1,
    }))
    const kept = keptDiscussion(posts)
    expect(kept).toHaveLength(DISCUSSION_KEPT.posts)
    expect(kept[0]?.text).toHaveLength(DISCUSSION_KEPT.chars)
    expect(kept[0]?.text.endsWith('…')).toBe(true)
    expect(kept[1]).toEqual({ author: 'u1', text: 'short', accepted: true })
  })
})
