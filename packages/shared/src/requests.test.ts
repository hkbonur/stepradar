import { describe, expect, it } from 'vitest'
import { DISCUSSION_READ, checkRequestAnswer, plainWords, subredditName } from './requests'

const POST = {
  externalId: 't3_1y3ft7h',
  url: 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose/',
  title: 'How did you choose your AI automation niche as a beginner?',
  text: 'I keep going back and forth between clinics and agencies.',
  author: { handle: 'Particular_Alarm2474', name: 'Particular_Alarm2474' },
  postedAt: 1_795_461_751_000,
  comments: 11,
  score: 4,
  community: 'n8n',
  discussion: [
    {
      externalId: 't1_od7k2p1',
      author: 'dana_ops',
      text: 'We use Jotform and chase every client for their documents by hand.',
      url: 'https://old.reddit.com/r/n8n/comments/1y3ft7h/x/od7k2p1/',
    },
  ],
}

describe('subredditName', () => {
  it('reads the name the operator typed, however they wrote it', () => {
    expect(subredditName('n8n')).toBe('n8n')
    expect(subredditName(' r/n8n ')).toBe('n8n')
    expect(subredditName('/r/SaaS/')).toBe('SaaS')
    expect(subredditName('https://www.reddit.com/r/nocode/new/')).toBe('nocode')
    expect(subredditName('old.reddit.com/r/Entrepreneur')).toBe('Entrepreneur')
  })

  it('refuses what is no subreddit', () => {
    expect(subredditName('')).toBeNull()
    expect(subredditName('r/')).toBeNull()
    expect(subredditName('two words')).toBeNull()
    expect(subredditName('u/someone')).toBeNull()
    expect(subredditName('r/a')).toBeNull()
    expect(subredditName('r/' + 'x'.repeat(22))).toBeNull()
  })
})

describe('checkRequestAnswer', () => {
  it('takes a subreddit read: its posts read whole, and its rules when they were asked', () => {
    expect(checkRequestAnswer('read_subreddit', { posts: [POST], rules: 'No self-promotion outside Fridays.' })).toEqual({
      kind: 'valid',
      answer: { kind: 'read_subreddit', posts: [POST], rules: 'No self-promotion outside Fridays.' },
    })
  })

  it('refuses a post that is no Reddit post or was not read whole', () => {
    expect(checkRequestAnswer('read_subreddit', { posts: [{ ...POST, externalId: 't1_abc' }], rules: null })).toMatchObject({
      kind: 'invalid',
      error: expect.stringMatching(/externalId/),
    })
    const { text: _text, ...titleOnly } = POST
    expect(checkRequestAnswer('read_subreddit', { posts: [titleOnly], rules: null })).toMatchObject({
      kind: 'invalid',
      error: expect.stringMatching(/text/),
    })
  })

  it('refuses comments past what a post brings with it, in number or in length', () => {
    const [comment] = POST.discussion
    if (comment === undefined) throw new Error('the post has no comment')
    const many = { ...POST, discussion: Array.from({ length: DISCUSSION_READ.comments + 1 }, () => comment) }
    expect(checkRequestAnswer('read_subreddit', { posts: [many], rules: null })).toMatchObject({ kind: 'invalid' })
    const long = { ...POST, discussion: [{ ...comment, text: 'x'.repeat(DISCUSSION_READ.chars + 1) }] }
    expect(checkRequestAnswer('read_subreddit', { posts: [long], rules: null })).toMatchObject({
      kind: 'invalid',
      error: expect.stringMatching(/discussion\.0\.text/),
    })
  })

  it('takes what Reddit’s search found: each post with the query that found it, and the rules read beside them', () => {
    const answer = { posts: [{ ...POST, query: 'Jotform alternative' }], rules: [{ subreddit: 'n8n', rules: '1. Be kind.' }] }
    expect(checkRequestAnswer('search_reddit', answer)).toEqual({ kind: 'valid', answer: { kind: 'search_reddit', ...answer } })
    expect(checkRequestAnswer('search_reddit', { posts: [POST], rules: [] })).toMatchObject({
      kind: 'invalid',
      error: expect.stringMatching(/posts\.0\.query/),
    })
  })
})

describe('the comments read under the account’s replies', () => {
  const REPLY = {
    externalId: 't1_od7k2p2',
    parentId: 't1_od7k2p1',
    author: 'dana_ops',
    text: 'Which queue do you use for the retries?',
    url: 'https://old.reddit.com/r/n8n/comments/1y3ft7h/x/od7k2p2/',
    postedAt: 1_795_461_751_000,
  }

  it('takes each reply under the operator’s comments, with the rules when asked', () => {
    expect(checkRequestAnswer('read_comments', { replies: [REPLY], rules: '1. Be kind.' })).toEqual({
      kind: 'valid',
      answer: { kind: 'read_comments', replies: [REPLY], rules: '1. Be kind.' },
    })
    expect(checkRequestAnswer('read_comments', { replies: [], rules: null })).toMatchObject({ kind: 'valid' })
  })

  it('refuses a reply that is no Reddit comment, or says not what it answers', () => {
    expect(checkRequestAnswer('read_comments', { replies: [{ ...REPLY, externalId: 't3_od7k2p2' }], rules: null })).toMatchObject({
      kind: 'invalid',
      error: expect.stringMatching(/externalId/),
    })
    const { parentId: _parentId, ...orphan } = REPLY
    expect(checkRequestAnswer('read_comments', { replies: [orphan], rules: null })).toMatchObject({
      kind: 'invalid',
      error: expect.stringMatching(/parentId/),
    })
  })
})

describe('a reply the extension posted', () => {
  it('takes the comment Reddit shows, read back, and whether it was there before', () => {
    const posted = {
      permalink: 'https://old.reddit.com/r/n8n/comments/1y3ft7h/x/od7k2p1/',
      externalId: 't1_od7k2p1',
      text: 'Try a form step.',
      already: false,
    }
    expect(checkRequestAnswer('post_reply', posted)).toEqual({ kind: 'valid', answer: { kind: 'post_reply', ...posted } })
    expect(checkRequestAnswer('post_reply', { ...posted, externalId: 't3_od7k2p1' })).toMatchObject({ kind: 'invalid' })
  })
})

describe('plainWords', () => {
  it('reads a markdown draft as the words Reddit shows once it renders it', () => {
    const draft = 'Try **this**:\n\n- one\n- two\n\nSee [the docs](https://example.com/docs).\n\n1. `code` too'
    expect(plainWords(draft)).toBe('Try this: one two See the docs. code too')
    expect(plainWords('First paragraph.\n\nSecond   one.')).toBe('First paragraph. Second one.')
    expect(plainWords('Set my_flag to *true*, not __false__.')).toBe('Set my_flag to true, not false.')
  })
})
