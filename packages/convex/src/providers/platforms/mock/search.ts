import { isFeedPlatform, type Platform } from '@stepradar/shared'
import type { FoundThread, SearchQuery } from '../types'

const HOUR_MS = 3_600_000

type Story = { title: string; summary: string; topics: string[] }

/** Where a mock forum's threads are, when the search is not kept to the account's categories. */
const FORUM_CATEGORIES = ['Questions', 'Help me Build my Workflow', 'Tips & Tricks']

const STORIES: Record<Platform, Story[]> = {
  reddit: [
    {
      title: 'n8n webhook fails silently when the client sends a form, how do I debug?',
      summary: 'r/n8n thread, 140 comments, most answers are about error workflows.',
      topics: ['n8n', 'webhooks', 'debugging'],
    },
    {
      title: 'What is everyone using to collect documents from clients?',
      summary: 'r/smallbusiness, people complain about chasing emails for PDFs.',
      topics: ['documents', 'customers', 'forms'],
    },
  ],
  // A post on X or LinkedIn has no title: its words are the post.
  x: [
    {
      title: '',
      summary: 'Anyone have a Typeform alternative that sends the answers straight into an n8n workflow? Webhooks keep timing out.',
      topics: ['forms', 'n8n', 'webhooks'],
    },
    {
      title: '',
      summary: 'Chasing three clients for the same onboarding documents again. There has to be a better way than email.',
      topics: ['documents', 'customers'],
    },
  ],
  linkedin: [
    {
      title: '',
      summary: 'We moved our client intake off Jotform this quarter. What do other agencies use to collect forms and files before kickoff?',
      topics: ['forms', 'customers', 'documents'],
    },
    {
      title: '',
      summary: 'Our ops team spends hours a week copying form answers into the CRM. Looking for a tool that plugs into our automations.',
      topics: ['forms', 'workflows'],
    },
  ],
  forum: [
    {
      title: 'Form submissions reach the webhook twice when the client double-clicks',
      summary: 'My n8n form webhook runs twice when the client double-clicks submit. How do you dedupe it before the workflow runs?',
      topics: ['webhooks', 'forms', 'debugging'],
    },
    {
      title: 'How do you collect files from clients before a workflow runs?',
      summary: 'Building an onboarding workflow in n8n: what do you use to get documents and forms back from clients?',
      topics: ['documents', 'customers', 'workflows'],
    },
  ],
}

/**
 * Fixed, plausible stories so demos and tests hear the same threads. Their
 * post times sit a fixed number of hours before the search, a day apart, so
 * a source's stories spread over the last three days.
 */
export function mockSearch(source: Platform): (query: SearchQuery) => Promise<FoundThread[]> {
  return async (query) => {
    const now = Date.now()
    // The fixed stories are about automation and agents; an account in another niche hears stories about its own terms,
    // or its niche when the search asks none (a forum's new topics).
    const terms = query.terms.length > 0 ? query.terms : [query.niche]
    const fixed = STORIES[source]
    const stories = fixed.some((story) => termBonus(terms, story.topics) > 0) ? fixed : nicheStories(source, terms)
    // A search kept to communities finds its stories there, as other threads than the ones found everywhere.
    const kept = query.communities !== null && query.communities.length > 0 ? query.communities : null
    return stories.slice(0, query.limit).map((story, index) => ({
      externalId: kept === null ? `mock-${source}-${index}` : `mock-${source}-kept-${index}`,
      url: `https://example.com/${source}/${index}`,
      title: story.title === '' ? null : story.title,
      text: story.summary,
      postedAt: now - (6 + index * 24) * HOUR_MS,
      author: { handle: 'mock_author', name: 'mock_author' },
      reach: 100 - index * 17 + termBonus(terms, story.topics),
      community: communityOf(source, kept, index, story),
      topics: story.topics,
    }))
  }
}

/** Where a mock story was said: a subreddit named for its topic, a forum's category, or one the search was kept to; nowhere on X and LinkedIn. */
function communityOf(source: Platform, kept: string[] | null, index: number, story: Story): string | null {
  if (isFeedPlatform(source)) return null
  const keptTo = kept?.[index % kept.length]
  if (keptTo !== undefined) return keptTo
  return source === 'reddit' ? (story.topics[0] ?? null) : (FORUM_CATEGORIES[index % FORUM_CATEGORIES.length] ?? null)
}

/** Stories shaped like the source's, about the account's first two terms; none without a term. */
function nicheStories(source: Platform, terms: string[]): Story[] {
  const [first, second = first] = terms.map((term) => term.toLowerCase())
  if (first === undefined || second === undefined) return []
  const topics = (term: string) => term.split(/\s+/).filter((word) => word !== '')
  const by: Record<Platform, Story[]> = {
    reddit: [
      {
        title: `What do you wish you knew before starting with ${first}?`,
        summary: `Beginners' regrets, 90 comments.`,
        topics: topics(first),
      },
      {
        title: `${second} keeps going wrong, what am I missing?`,
        summary: `Most answers point at the same setting.`,
        topics: topics(second),
      },
    ],
    x: [
      { title: '', summary: `Anyone else find ${first} harder than it should be? Looking for what actually works.`, topics: topics(first) },
      { title: '', summary: `${second} broke again today. What do you all use instead?`, topics: topics(second) },
    ],
    linkedin: [
      { title: '', summary: `A question for my network: how does your team handle ${first}?`, topics: topics(first) },
      { title: '', summary: `We are rethinking ${second} for next year. Recommendations welcome.`, topics: topics(second) },
    ],
    forum: [
      {
        title: `Best way to handle ${first} for a client project?`,
        summary: `A Questions thread with a screenshot of the setup.`,
        topics: topics(first),
      },
      {
        title: `${second}: it works locally but not in production`,
        summary: `Two replies so far, neither solved it.`,
        topics: topics(second),
      },
    ],
  }
  return by[source]
}

function termBonus(terms: string[], topics: string[]): number {
  const lower = terms.map((term) => term.toLowerCase())
  return topics.filter((topic) => lower.some((term) => term.includes(topic) || topic.includes(term))).length * 10
}
