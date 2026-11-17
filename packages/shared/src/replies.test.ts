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
  snippetVerdict,
  FOUND_WAIT_MS,
  namesSponsor,
  replyProblems,
  replyRuleCovers,
  replyRuleOf,
  type HeardThread,
  fitVerdict,
} from './replies'

const NOW = Date.UTC(2026, 9, 13, 12)
const HEARD_FIT_FOR_SNIPPETS = {
  relevant: true,
  intent: 'question' as const,
  replyWorthy: true,
  score: 0.8,
  confidence: 0.7,
  reason: 'asks for a tool',
}
const HOUR = 3_600_000

function heard(overrides: Partial<HeardThread> = {}): HeardThread {
  return {
    origin: 'search',
    externalId: '1840',
    comments: null,
    title: null,
    text: 'What is your go-to setup for n8n tutorials?',
    url: 'https://x.com/dana_automates/status/1840',
    postedAt: NOW - HOUR,
    author: { handle: 'dana_automates', name: 'Dana Ruiz' },
    reach: 12_400,
    community: null,
    pillar: 'n8n tutorials',
    ...overrides,
  }
}

const CONTEXT = { platform: 'x' as const, accountHandle: 'ada_builds', answered: new Set<string>(), now: NOW }

describe('what the listener keeps', () => {
  it('keeps a recent post with reach in the pillars', () => {
    expect(heardVerdict(heard(), CONTEXT)).toEqual({ kind: 'keep' })
  })

  it("drops the account's own posts, answered posts and old posts", () => {
    expect(heardVerdict(heard({ author: { handle: '@Ada_Builds', name: 'Ada' } }), CONTEXT).kind).toBe('drop')
    expect(heardVerdict(heard(), { ...CONTEXT, answered: new Set(['1840']) }).kind).toBe('drop')
    expect(heardVerdict(heard({ postedAt: NOW - REPLY_FRESH_MS.search - 1 }), CONTEXT).kind).toBe('drop')
  })

  it('keeps a found post from an author with few followers: a buyer is a buyer (ADR 0007)', () => {
    expect(heardVerdict(heard({ author: { handle: 'tomtries', name: 'Tom' }, reach: 40 }), CONTEXT)).toEqual({ kind: 'keep' })
  })

  it('keeps a forum topic for three days, where a found post elsewhere goes cold in hours', () => {
    const forum = { ...CONTEXT, platform: 'forum' as const }
    expect(heardVerdict(heard({ postedAt: NOW - 2 * 24 * HOUR }), forum)).toEqual({ kind: 'keep' })
    expect(heardVerdict(heard({ postedAt: NOW - FORUM_SEARCH_FRESH_MS - 1 }), forum).kind).toBe('drop')
  })

  it('keeps a mention from a small account, and for longer than a found post', () => {
    const mention = heard({ origin: 'mention', author: { handle: 'tomtries', name: 'Tom' }, reach: 410, postedAt: NOW - 20 * HOUR })
    expect(heardVerdict(mention, CONTEXT)).toEqual({ kind: 'keep' })
  })

  it("keeps a stranger's post naming the sponsor for the writer (ADR 0007)", () => {
    expect(heardVerdict(heard({ text: "Has anyone tried formstep's forms?" }), CONTEXT)).toEqual({ kind: 'keep' })
    expect(namesSponsor("Has anyone tried formstep's forms?", 'Formstep')).toBe(true)
    expect(namesSponsor('Formsteps are hard', 'Formstep')).toBe(false)
    expect(DRAFT_STALE_MS).toBeGreaterThan(REPLY_FRESH_MS.search)
  })
})

describe('what a reply may say', () => {
  it('holds a reply to its platform: X counts to 280 and takes no link, Reddit takes a long reply with one', () => {
    expect(replyProblems('Cap the retries and alert on the last one.', 'x')).toEqual([])
    expect(replyProblems('  ', 'x')).toEqual(['Write the reply.'])
    expect(replyProblems('a'.repeat(281), 'x')).toEqual(['A reply on X is at most 280 characters; this one is 281.'])
    expect(replyProblems('See https://example.com', 'x')).toEqual(['Leave links out of a reply on X.'])
    expect(replyProblems(`${'a'.repeat(900)} https://example.com`, 'reddit')).toEqual([])
    expect(replyProblems('a'.repeat(1_251), 'linkedin')).toEqual(['A reply on LinkedIn is at most 1250 characters; this one is 1251.'])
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

  it('keeps a buyer who asks for help, and a pasted post whatever it says', () => {
    expect(heardVerdict(heard({ text: 'Looking for a Typeform alternative that chases clients for documents' }), CONTEXT)).toEqual({
      kind: 'keep',
    })
    expect(heardVerdict(heard({ origin: 'pasted', text: '[For Hire] forms expert' }), CONTEXT)).toEqual({ kind: 'keep' })
  })
})

describe('a thread read from its snippet', () => {
  const thread = {
    title: 'Typeform alternative for client intake?',
    text: 'We need reminders and file uploads.',
    community: 'smallbusiness',
  }

  it('keeps a customer as a found thread is kept, and drops a job post or a thread that asks for nothing', () => {
    expect(snippetVerdict(thread, { ...HEARD_FIT_FOR_SNIPPETS, intent: 'recommendation' }, 'Formstep')).toEqual({ kind: 'keep' })
    expect(snippetVerdict({ ...thread, title: '[For Hire] forms expert' }, HEARD_FIT_FOR_SNIPPETS, 'Formstep')).toEqual({
      kind: 'drop',
      reason: 'offers or seeks work, not a tool',
    })
    expect(snippetVerdict(thread, { ...HEARD_FIT_FOR_SNIPPETS, intent: 'discussion' }, 'Formstep').kind).toBe('drop')
  })
})

describe('reach and freshness beyond X', () => {
  it('drops no Reddit thread for its score, and answers a pasted thread however old it is', () => {
    expect(heardVerdict(heard({ reach: 3 }), { ...CONTEXT, platform: 'reddit' })).toEqual({ kind: 'keep' })
    expect(heardVerdict(heard({ origin: 'pasted', postedAt: NOW - 30 * 24 * HOUR }), CONTEXT)).toEqual({ kind: 'keep' })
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

  it('lets a thread found on the web wait for the paste three days after it was heard', () => {
    expect(staleAt({ ...written, status: 'found', origin: 'web', writtenAt: undefined }, 'reddit')).toBe(NOW - 2 * HOUR + FOUND_WAIT_MS)
  })

  it('keeps a forum topic draft while the topic still takes answers, and a pasted one a day', () => {
    expect(staleAt(written, 'forum')).toBe(NOW - 3 * HOUR + FORUM_SEARCH_FRESH_MS)
    expect(staleAt({ ...written, thread: { postedAt: NOW - 70 * HOUR } }, 'forum')).toBe(NOW - HOUR + DRAFT_STALE_MS)
    expect(staleAt({ ...written, origin: 'pasted', thread: { postedAt: null } }, 'forum')).toBe(NOW - HOUR + DRAFT_STALE_MS)
  })

  it('asks for its link two days after the operator opened it, while it waits', () => {
    expect(asksForLink(written, NOW)).toBe(false)
    expect(asksForLink({ ...written, openedAt: NOW }, NOW + MATCH_WINDOW_MS)).toBe(false)
    expect(asksForLink({ ...written, openedAt: NOW }, NOW + MATCH_WINDOW_MS + 1)).toBe(true)
    expect(asksForLink({ ...written, status: 'posted', openedAt: NOW }, NOW + MATCH_WINDOW_MS + 1)).toBe(false)
  })
})

describe('Today', () => {
  const fit = { relevant: true, intent: 'question' as const, replyWorthy: true, score: 0.8, confidence: 0.7, reason: 'about retries' }

  it('ranks a draft by its fit, weighed by the freshness left in its thread, and a pasted one by its fit alone', () => {
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW } }, 'x', NOW)).toBe(0.8)
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW - REPLY_FRESH_MS.search / 2 } }, 'x', NOW)).toBeCloseTo(0.4)
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW - 2 * REPLY_FRESH_MS.search } }, 'x', NOW)).toBe(0)
    expect(draftRank({ origin: 'pasted', fit, thread: { postedAt: null } }, 'x', NOW)).toBe(0.8)
    // A forum topic keeps its freshness for days.
    expect(draftRank({ origin: 'search', fit, thread: { postedAt: NOW - FORUM_SEARCH_FRESH_MS / 2 } }, 'forum', NOW)).toBeCloseTo(0.4)
  })
})
