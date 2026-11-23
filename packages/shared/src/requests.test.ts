import { describe, expect, it } from 'vitest'
import { parseRequestAnswer, subredditName } from './requests'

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

describe('parseRequestAnswer', () => {
  it('takes a subreddit read: its posts read whole, and its rules when they were asked', () => {
    const answer = parseRequestAnswer('read_subreddit', { posts: [POST], rules: 'No self-promotion outside Fridays.' })
    expect(answer).toEqual({ kind: 'read_subreddit', posts: [POST], rules: 'No self-promotion outside Fridays.' })
  })

  it('refuses a post that is no Reddit post or was not read whole', () => {
    expect(() => parseRequestAnswer('read_subreddit', { posts: [{ ...POST, externalId: 't1_abc' }], rules: null })).toThrow(/externalId/)
    const { text: _text, ...titleOnly } = POST
    expect(() => parseRequestAnswer('read_subreddit', { posts: [titleOnly], rules: null })).toThrow(/text/)
  })
})
