import { namesSponsor } from '@stepradar/shared'
import type { FoundThread, SearchQuery } from '../src/providers/platforms'

/**
 * A test's Reddit search, in place of the mock reader's fixed stories:
 * plausible posts about the query's terms, or the account's niche when it
 * asks none. Each three-hour window hears a fresh set, seeded by the terms
 * and the window, so a second sweep in the same window hears the same posts
 * (and answers none of them twice), and the next window hears new ones. The
 * set always holds found posts with a high and a low score, one too old to
 * answer, and, in turn, a post naming the sponsor and a post about politics,
 * so every filter and a rule like "never reply to politics" has something to
 * act on. A query for the profile's names also hears someone stuck with a
 * competitor it names. The posts are said in no subreddit, so no community's
 * rules hold a reply back: the readers and forums tests cover those.
 */

/** How long a window hears the same set. */
export const LISTENER_WINDOW_MS = 3 * 3_600_000
const HOUR_MS = 3_600_000

interface Author {
  handle: string
  score: number
}

const AUTHORS: Author[] = [
  { handle: 'dana_automates', score: 124 },
  { handle: 'opsjoe', score: 31 },
  { handle: 'buildwithkai', score: 258 },
  { handle: 'mira_ships', score: 54 },
  { handle: 'nocode_nina', score: 9 },
  { handle: 'tomtries', score: 4 },
]

const FOUND: ((topic: string) => string)[] = [
  (topic) => `Spent all day on ${inSentence(topic)}. Why does nobody talk about what happens when a step fails halfway?`,
  (topic) => `What's your go-to setup for ${inSentence(topic)}? Mine keeps breaking on Mondays.`,
  (topic) => `Unpopular opinion: most ${inSentence(topic)} tutorials skip the only hard part, the error path.`,
  (topic) => `Is ${inSentence(topic)} still worth learning, or is it all agents now?`,
  (topic) => `Three weeks into ${inSentence(topic)} and I finally get why people name every step.`,
]

/** One item of a list by a seeded index; the lists are constants, so an empty one is a bug. */
function pick<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length]
  if (item === undefined) throw new Error('the test listener picked from an empty list')
  return item
}

/** A topic inside a sentence: "Automation fails" reads "automation fails", while "AI agents" and "n8n" keep their case. */
function inSentence(topic: string): string {
  return /^[A-Z][a-z]/.test(topic) ? topic.charAt(0).toLowerCase() + topic.slice(1) : topic
}

/** A Reddit post by the author, `hoursAgo` before now, its id unique in its window's set. */
function redditPost(seed: number, index: number, text: string, at: { hoursAgo: number; author: Author; term: string }): FoundThread {
  const id = (seed % 1_000_000) * 100 + index
  return {
    externalId: `t3_${id.toString(36)}`,
    title: null,
    text,
    url: `https://www.reddit.com/r/test/comments/${id.toString(36)}/`,
    postedAt: Date.now() - at.hoursAgo * HOUR_MS,
    author: { handle: at.author.handle, name: at.author.handle },
    reach: at.author.score,
    community: null,
    comments: 0,
    topics: [at.term],
  }
}

/**
 * The window's posts in the terms, seeded by them: found posts with a high
 * and a low score, one too old to answer, and a post naming the sponsor on
 * even windows and a post about politics on odd ones.
 */
export async function testListener(query: SearchQuery): Promise<FoundThread[]> {
  const window = Math.floor(Date.now() / LISTENER_WINDOW_MS)
  const terms = query.terms.length > 0 ? query.terms : [query.niche]
  const seed = hash(`${terms.join('|')}:${window}`)
  const termAt = (index: number) => pick(terms, seed + index)
  const posts: FoundThread[] = []
  for (let index = 0; index < 4; index += 1) {
    const term = termAt(index)
    // The fourth found post is too old to answer.
    const hoursAgo = index === 3 ? 20 : 1 + index * 2
    posts.push(redditPost(seed, 2 + index, pick(FOUND, seed + index)(term), { hoursAgo, author: pick(AUTHORS, seed + index), term }))
  }
  const big = pick(AUTHORS, 2)
  posts.push(
    window % 2 === 0
      ? redditPost(seed, 6, `Has anyone here tried ${query.sponsorName}? Looking for something like it.`, {
          hoursAgo: 3,
          author: big,
          term: termAt(1),
        })
      : redditPost(seed, 6, `Politics aside, will the new AI bill change ${inSentence(termAt(2))} for small shops overnight?`, {
          hoursAgo: 2,
          author: big,
          term: termAt(2),
        })
  )
  // A query for the profile's names also hears someone stuck with a competitor it names (ADR 0007).
  const competitor = query.named ? query.terms.find((term) => !namesSponsor(term, query.sponsorName)) : undefined
  if (competitor !== undefined) {
    posts.push(
      redditPost(seed, 7, `Stuck with ${competitor} again: it can't send each customer their own form. Any way around it?`, {
        hoursAgo: 2,
        author: pick(AUTHORS, seed + 4),
        term: competitor,
      })
    )
  }
  return posts.sort((a, b) => b.postedAt - a.postedAt)
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return Math.abs(h >>> 0)
}
