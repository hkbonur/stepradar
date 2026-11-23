import type { ReadSubredditAsk } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import type { ListedPost, RedditPage } from '../src/page'
import { readSubreddit, readThread } from '../src/sweep'

const HOUR = 3_600_000
const NOW = Date.UTC(2026, 10, 23, 12)

function listed(id: string, hoursAgo: number): ListedPost {
  return {
    externalId: `t3_${id}`,
    url: `https://old.reddit.com/r/n8n/comments/${id}/a_post/`,
    title: `Post ${id}`,
    author: `author_${id}`,
    postedAt: NOW - hoursAgo * HOUR,
    comments: 2,
    score: 5,
    community: 'n8n',
  }
}

/** A browser that shows the pages given, and records what it was asked to open. */
function browser(pages: Record<string, RedditPage>) {
  const opened: string[] = []
  return {
    opened,
    read: async (url: string): Promise<RedditPage> => {
      opened.push(url)
      return pages[url] ?? { kind: 'unreadable', title: 'Page not found' }
    },
  }
}

const ask = (fields: Partial<ReadSubredditAsk> = {}): ReadSubredditAsk => ({
  subreddit: 'n8n',
  since: NOW - 24 * HOUR,
  limit: 10,
  known: [],
  rules: false,
  ...fields,
})
const thread = (post: ListedPost): RedditPage => ({ kind: 'thread', post: { ...post, text: `The text of ${post.title}.` } })
const LISTING = 'https://old.reddit.com/r/n8n/new/'

describe('readSubreddit', () => {
  it('reads whole only the new posts it was not told it knows, at most as many as asked', async () => {
    const posts = [listed('a', 1), listed('b', 2), listed('c', 3), listed('old', 30)]
    const pages = { [LISTING]: { kind: 'listing', posts } as const, ...Object.fromEntries(posts.map((post) => [post.url, thread(post)])) }
    const chrome = browser(pages)
    const answer = await readSubreddit(ask({ known: ['t3_b'], limit: 1 }), chrome.read, async () => {})
    expect(chrome.opened).toEqual([LISTING, posts[0]?.url])
    expect(answer).toEqual({
      posts: [{ ...listed('a', 1), author: { handle: 'author_a', name: 'author_a' }, text: 'The text of Post a.' }],
      rules: null,
    })
  })

  it('reads the rules only when asked, and leaves out a post whose page it cannot read', async () => {
    const posts = [listed('a', 1), listed('gone', 2)]
    const chrome = browser({
      [LISTING]: { kind: 'listing', posts },
      [posts[0]?.url ?? '']: thread(listed('a', 1)),
      'https://old.reddit.com/r/n8n/about/rules/': { kind: 'rules', rules: '1. Be kind.' },
    })
    const answer = await readSubreddit(ask({ rules: true }), chrome.read, async () => {})
    expect(answer.posts.map((post) => post.externalId)).toEqual(['t3_a'])
    expect(answer.rules).toBe('1. Be kind.')
  })

  it('fails with what Reddit showed when the subreddit itself cannot be read', async () => {
    const chrome = browser({ [LISTING]: { kind: 'unreadable', title: 'Welcome to Reddit' } })
    await expect(readSubreddit(ask(), chrome.read, async () => {})).rejects.toThrow('Reddit showed "Welcome to Reddit" instead of r/n8n.')
  })
})

describe('readThread', () => {
  const ASK = { externalId: 't3_a', url: 'https://www.reddit.com/r/n8n/comments/a/a_post/?utm_source=share', subreddit: 'n8n', rules: true }

  it('reads a thread found on the web whole on old.reddit, with the rules when asked', async () => {
    const post = listed('a', 1)
    const chrome = browser({
      'https://old.reddit.com/r/n8n/comments/a/a_post/': thread(post),
      'https://old.reddit.com/r/n8n/about/rules/': { kind: 'rules', rules: '1. Be kind.' },
    })
    const answer = await readThread(ASK, chrome.read, async () => {})
    expect(answer).toEqual({
      post: { ...post, author: { handle: 'author_a', name: 'author_a' }, text: 'The text of Post a.' },
      rules: '1. Be kind.',
    })
  })

  it('answers no post when Reddit no longer shows it', async () => {
    const chrome = browser({})
    expect(await readThread({ ...ASK, rules: false }, chrome.read, async () => {})).toEqual({ post: null, rules: null })
  })
})
