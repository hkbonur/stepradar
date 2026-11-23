// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readRedditPage } from '../src/page'

/** happy-dom's own controls on the test window, which its types do not put on `window`. */
function setURL(url: string): void {
  ;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url)
}

/** Shows a saved old.reddit page (signed-in name and session tokens taken out) at its URL. */
function open(fixture: string, url: string): void {
  setURL(url)
  document.documentElement.innerHTML = readFileSync(join(import.meta.dirname, 'fixtures', fixture), 'utf-8')
}

describe('readRedditPage', () => {
  it('lists a subreddit’s newest posts with what a sweep needs to pick the new ones', () => {
    open('listing.html', 'https://old.reddit.com/r/n8n/new/')
    const page = readRedditPage()
    if (page.kind !== 'listing') throw new Error(`read a ${page.kind}`)
    expect(page.posts).toHaveLength(25)
    expect(page.posts[0]).toEqual({
      externalId: 't3_1y3rhaf',
      url: 'https://old.reddit.com/r/n8n/comments/1y3rhaf/is_ai_automation_still_worth_getting_into_in_2026/',
      title: 'Is AI automation still worth getting into in 2026, or are there better ways to earn online?',
      author: 'MilaSecretVIP',
      postedAt: 1_795_461_751_000,
      comments: 1,
      score: 4,
      community: 'n8n',
    })
  })

  it('reads a post whole from its own page', () => {
    open('thread.html', 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose_your_ai_automation_niche_as_a/')
    const page = readRedditPage()
    if (page.kind !== 'thread') throw new Error(`read a ${page.kind}`)
    expect(page.post).toMatchObject({
      externalId: 't3_1y3ft7h',
      title: 'How did you choose your AI automation niche as a beginner?',
      author: 'Particular_Alarm2474',
    })
    expect(page.post.text.length).toBeGreaterThan(400)
    expect(page.post.text).not.toMatch(/n8n is an extendable workflow automation tool/)
  })

  it('reads a subreddit’s rules as numbered text', () => {
    open('rules.html', 'https://old.reddit.com/r/n8n/about/rules/')
    const page = readRedditPage()
    if (page.kind !== 'rules') throw new Error(`read a ${page.kind}`)
    expect(page.rules).toMatch(/^1\. No Spam & No Clickbait\nYou are welcome to post often!/)
    expect(page.rules.split('\n\n')).toHaveLength(11)
  })

  it('says so when Reddit shows its challenge instead of the page', () => {
    setURL('https://old.reddit.com/r/n8n/new/')
    document.documentElement.innerHTML = '<head><title>Welcome to Reddit</title></head><body><div>Skip to main content</div></body>'
    expect(readRedditPage()).toEqual({ kind: 'unreadable', title: 'Welcome to Reddit' })
  })
})
