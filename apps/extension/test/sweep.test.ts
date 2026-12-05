import {
  DISCUSSION_READ,
  redditSearchUrl,
  xSearchUrl,
  type ReadSubredditAsk,
  type ReadThreadsAsk,
  type SearchFeedAsk,
  type SearchRedditAsk,
} from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import type { FeedPage, FeedPostSeen } from '../src/feed-page'
import type { ListedPost, RedditPage } from '../src/page'
import { readComments, readSubreddit, readThreads, searchFeed, searchReddit, type FeedSite } from '../src/sweep'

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
const thread = (post: ListedPost): RedditPage => ({
  kind: 'thread',
  post: { ...post, text: `The text of ${post.title}.` },
  comments: [],
  commentBox: 'signed-out',
})
const LISTING = 'https://old.reddit.com/r/n8n/new/'

describe('readSubreddit', () => {
  it('reads whole only the new posts it was not told it knows, at most as many as asked', async () => {
    const posts = [listed('a', 1), listed('b', 2), listed('c', 3), listed('old', 30)]
    const pages = { [LISTING]: { kind: 'listing', posts } as const, ...Object.fromEntries(posts.map((post) => [post.url, thread(post)])) }
    const chrome = browser(pages)
    const answer = await readSubreddit(ask({ known: ['t3_b'], limit: 1 }), chrome.read, async () => {})
    expect(chrome.opened).toEqual([LISTING, posts[0]?.url])
    expect(answer).toEqual({
      posts: [{ ...listed('a', 1), author: { handle: 'author_a', name: 'author_a' }, text: 'The text of Post a.', discussion: [] }],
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

describe('the comments read with a post', () => {
  it('brings the first comments in the page’s order, each cut to what the backend takes', async () => {
    const post = listed('a', 1)
    const comments = Array.from({ length: DISCUSSION_READ.comments + 3 }, (_, index) => ({
      externalId: `t1_c${index}`,
      parentId: index === 0 ? 't3_a' : 't1_c0',
      author: `reader_${index}`,
      text: index === 1 ? 'x'.repeat(DISCUSSION_READ.chars + 40) : `Comment ${index}.`,
      url: `https://old.reddit.com/r/n8n/comments/a/a_post/c${index}/`,
      postedAt: NOW - HOUR,
    }))
    const chrome = browser({
      [LISTING]: { kind: 'listing', posts: [post] },
      [post.url]: { kind: 'thread', post: { ...post, text: 'A post.' }, comments, commentBox: 'signed-out' },
    })
    const [read] = (await readSubreddit(ask(), chrome.read, async () => {})).posts
    expect(read?.discussion).toHaveLength(DISCUSSION_READ.comments)
    expect(read?.discussion[0]).toEqual({
      externalId: 't1_c0',
      author: 'reader_0',
      text: 'Comment 0.',
      url: 'https://old.reddit.com/r/n8n/comments/a/a_post/c0/',
    })
    expect(read?.discussion[1]?.text).toHaveLength(DISCUSSION_READ.chars)
  })
})

describe('searchReddit', () => {
  const searchAsk = (fields: Partial<SearchRedditAsk> = {}): SearchRedditAsk => ({
    queries: ['Jotform alternative', '"client portal"'],
    since: NOW - 12 * HOUR,
    limit: 10,
    known: [],
    rulesFresh: [],
    ...fields,
  })
  const inSub = (id: string, community: string, hoursAgo: number): ListedPost => ({
    ...listed(id, hoursAgo),
    url: `https://old.reddit.com/r/${community}/comments/${id}/a_post/`,
    community,
  })

  it('reads each query’s newest page and each new post on it whole, with the query that found it first, a pause between pages', async () => {
    const a = inSub('a', 'smallbusiness', 1)
    const b = inSub('b', 'nocode', 2)
    const old = inSub('old', 'nocode', 30)
    const known = inSub('known', 'n8n', 1)
    const chrome = browser({
      [redditSearchUrl('Jotform alternative')]: { kind: 'listing', posts: [a, known, old] },
      [redditSearchUrl('"client portal"')]: { kind: 'listing', posts: [a, b] },
      ...Object.fromEntries([a, b, known, old].map((post) => [post.url, thread(post)])),
      'https://old.reddit.com/r/smallbusiness/about/rules/': { kind: 'rules', rules: '1. No ads.' },
    })
    let pauses = 0
    const answer = await searchReddit(searchAsk({ known: ['t3_known'], rulesFresh: ['NoCode'] }), chrome.read, async () => {
      pauses += 1
    })
    expect(answer.posts.map((post) => [post.externalId, post.community, post.query])).toEqual([
      ['t3_a', 'smallbusiness', 'Jotform alternative'],
      ['t3_b', 'nocode', '"client portal"'],
    ])
    // r/nocode's rules are fresh, so only r/smallbusiness's are read.
    expect(answer.rules).toEqual([{ subreddit: 'smallbusiness', rules: '1. No ads.' }])
    expect(chrome.opened).toEqual([
      redditSearchUrl('Jotform alternative'),
      a.url,
      redditSearchUrl('"client portal"'),
      b.url,
      'https://old.reddit.com/r/smallbusiness/about/rules/',
    ])
    expect(pauses).toBe(chrome.opened.length - 1)
  })

  it('stops at the limit over all queries', async () => {
    const posts = [inSub('a', 'n8n', 1), inSub('b', 'n8n', 2)]
    const chrome = browser({
      [redditSearchUrl('Jotform alternative')]: { kind: 'listing', posts },
      ...Object.fromEntries(posts.map((post) => [post.url, thread(post)])),
    })
    const answer = await searchReddit(searchAsk({ limit: 1, rulesFresh: ['n8n'] }), chrome.read, async () => {})
    expect(answer.posts.map((post) => post.externalId)).toEqual(['t3_a'])
    expect(chrome.opened).not.toContain(redditSearchUrl('"client portal"'))
  })

  it('leaves out a query whose search page Reddit does not show, and fails only when it shows none of them', async () => {
    const post = inSub('a', 'n8n', 1)
    const chrome = browser({
      [redditSearchUrl('"client portal"')]: { kind: 'listing', posts: [post] },
      [post.url]: thread(post),
    })
    const answer = await searchReddit(searchAsk({ rulesFresh: ['n8n'] }), chrome.read, async () => {})
    expect(answer.posts.map((found) => [found.externalId, found.query])).toEqual([['t3_a', '"client portal"']])
    await expect(searchReddit(searchAsk(), browser({}).read, async () => {})).rejects.toThrow(
      'Reddit showed "Page not found" instead of its search.'
    )
  })
})

describe('readComments', () => {
  const ITEM = 'https://www.reddit.com/r/n8n/comments/a/comment/c1/'
  const OTHER = 'https://old.reddit.com/r/n8n/comments/a/a_post/c2/'
  const ASK = {
    threadId: 't3_a',
    subreddit: 'n8n',
    items: [
      { externalId: 't1_c1', url: ITEM },
      { externalId: 't1_c2', url: OTHER },
    ],
    rules: false,
  }
  const comment = (id: string, parentId: string) => ({
    externalId: `t1_${id}`,
    parentId,
    author: `author_${id}`,
    text: `Reply ${id}.`,
    url: `https://old.reddit.com/r/n8n/comments/a/a_post/${id}/`,
    postedAt: NOW - HOUR,
  })
  const page = (...comments: ReturnType<typeof comment>[]): RedditPage => ({
    kind: 'thread',
    post: { ...listed('a', 5), text: 'A post.' },
    comments,
    commentBox: 'open',
  })

  it('reads each of the operator’s comments on old.reddit and answers with the replies right under it', async () => {
    const chrome = browser({
      'https://old.reddit.com/r/n8n/comments/a/comment/c1/': page(comment('c1', 't3_a'), comment('r1', 't1_c1'), comment('r2', 't1_r1')),
      'https://old.reddit.com/r/n8n/comments/a/a_post/c2/': page(comment('c2', 't3_a'), comment('r3', 't1_c2')),
      'https://old.reddit.com/r/n8n/about/rules/': { kind: 'rules', rules: '1. Be kind.' },
    })
    const answer = await readComments({ ...ASK, rules: true }, chrome.read, async () => {})
    expect(answer).toEqual({ replies: [comment('r1', 't1_c1'), comment('r3', 't1_c2')], rules: '1. Be kind.' })
  })

  it('leaves out a comment whose page shows no thread, and reads the others', async () => {
    const chrome = browser({
      'https://old.reddit.com/r/n8n/comments/a/a_post/c2/': page(comment('c2', 't3_a'), comment('r3', 't1_c2')),
    })
    expect(await readComments(ASK, chrome.read, async () => {})).toEqual({ replies: [comment('r3', 't1_c2')], rules: null })
  })

  it('fails with what Reddit showed when no comment’s page shows the thread', async () => {
    const chrome = browser({})
    await expect(readComments(ASK, chrome.read, async () => {})).rejects.toThrow(
      'Reddit showed "Page not found" instead of your comment in r/n8n.'
    )
  })
})

describe('searchFeed', () => {
  const X: FeedSite = { name: 'X', searchUrl: xSearchUrl }
  const since = NOW - 72 * HOUR
  const feedAsk = (fields: Partial<SearchFeedAsk> = {}): SearchFeedAsk => ({
    queries: ['"Tally alternative"', 'Formstep'],
    since,
    limit: 10,
    known: [],
    ...fields,
  })
  const seen = (id: string, hoursAgo: number): FeedPostSeen => ({
    externalId: id,
    url: `https://x.com/someone/status/${id}`,
    text: `Post ${id}`,
    author: { handle: 'someone', name: 'Someone' },
    postedAt: NOW - hoursAgo * HOUR,
    reach: 2,
  })
  /** A site that shows the search pages given, and records what it was asked to open. */
  function site(pages: Record<string, FeedPage>) {
    const opened: string[] = []
    return {
      opened,
      read: async (url: string): Promise<FeedPage> => {
        opened.push(url)
        return pages[url] ?? { kind: 'unreadable', title: 'Something went wrong' }
      },
    }
  }

  it('keeps each query’s new posts with the query that found them first, none known, none too old', async () => {
    const shown = site({
      [xSearchUrl('"Tally alternative"', since)]: { kind: 'results', posts: [seen('1', 2), seen('2', 3), seen('3', 100)] },
      [xSearchUrl('Formstep', since)]: { kind: 'results', posts: [seen('1', 2), seen('4', 5)] },
    })
    const { posts } = await searchFeed(feedAsk({ known: ['2'] }), X, shown.read, async () => {})
    expect(posts.map((post) => [post.externalId, post.query])).toEqual([
      ['1', '"Tally alternative"'],
      ['4', 'Formstep'],
    ])
  })

  it('stops at the limit over all queries', async () => {
    const shown = site({ [xSearchUrl('"Tally alternative"', since)]: { kind: 'results', posts: [seen('1', 2), seen('2', 3)] } })
    const { posts } = await searchFeed(feedAsk({ limit: 1 }), X, shown.read, async () => {})
    expect(posts.map((post) => post.externalId)).toEqual(['1'])
    expect(shown.opened).toHaveLength(1)
  })

  it('leaves out a query the site does not show, and fails only when none could be read', async () => {
    const one = site({ [xSearchUrl('Formstep', since)]: { kind: 'results', posts: [seen('4', 5)] } })
    expect((await searchFeed(feedAsk(), X, one.read, async () => {})).posts).toHaveLength(1)
    await expect(searchFeed(feedAsk(), X, site({}).read, async () => {})).rejects.toThrow(
      'X showed "Something went wrong" instead of its search.'
    )
  })

  it('fails at once on the sign-in page, since no other query would read either', async () => {
    const out = site({ [xSearchUrl('"Tally alternative"', since)]: { kind: 'signed-out' } })
    await expect(searchFeed(feedAsk(), X, out.read, async () => {})).rejects.toThrow('Sign in to X in this Chrome first')
    expect(out.opened).toHaveLength(1)
  })
})

describe('readThreads', () => {
  const ranked = (id: string, commentBox: 'open' | 'closed' | 'signed-out'): RedditPage => ({
    kind: 'thread',
    post: { ...listed(id, 24 * 400), text: `Which tool for ${id}?` },
    comments: [],
    commentBox,
  })
  const readAsk = (fields: Partial<ReadThreadsAsk> = {}): ReadThreadsAsk => ({
    urls: ['https://www.reddit.com/r/n8n/comments/a/a_post/', 'https://www.reddit.com/r/n8n/comments/b/a_post/'],
    rulesFresh: [],
    ...fields,
  })
  const RULES = 'https://old.reddit.com/r/n8n/about/rules/'

  it('reads each thread whole on old.reddit, says which take replies, and reads the rules not fresh', async () => {
    const chrome = browser({
      'https://old.reddit.com/r/n8n/comments/a/a_post/': ranked('a', 'open'),
      'https://old.reddit.com/r/n8n/comments/b/a_post/': ranked('b', 'closed'),
      [RULES]: { kind: 'rules', rules: '1. Be kind.' },
    })
    const answer = await readThreads(readAsk(), chrome.read, async () => {})
    expect(answer.posts.map((post) => [post.externalId, post.closed])).toEqual([
      ['t3_a', false],
      ['t3_b', true],
    ])
    expect(answer.rules).toEqual([{ subreddit: 'n8n', rules: '1. Be kind.' }])
  })

  it('reads no rules that are fresh, and leaves out a thread whose page shows no post', async () => {
    const chrome = browser({ 'https://old.reddit.com/r/n8n/comments/a/a_post/': ranked('a', 'open') })
    const answer = await readThreads(readAsk({ rulesFresh: ['N8N'] }), chrome.read, async () => {})
    expect(answer.posts.map((post) => post.externalId)).toEqual(['t3_a'])
    expect(chrome.opened).not.toContain(RULES)
  })

  it('fails read signed out, since only the signed-in operator sees whether a thread takes replies', async () => {
    const chrome = browser({ 'https://old.reddit.com/r/n8n/comments/a/a_post/': ranked('a', 'signed-out') })
    await expect(readThreads(readAsk({ urls: [readAsk().urls[0] ?? ''] }), chrome.read, async () => {})).rejects.toThrow(
      'Sign in to Reddit'
    )
  })

  it('fails when no thread could be read, with what Reddit showed', async () => {
    const chrome = browser({})
    await expect(readThreads(readAsk(), chrome.read, async () => {})).rejects.toThrow(
      'Reddit showed "Page not found" instead of the thread.'
    )
  })
})
