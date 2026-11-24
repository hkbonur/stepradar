// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findComment, postComment, readRedditPage } from '../src/page'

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

  it('reads each comment on a thread’s page with the one it answers, nested replies too, and leaves out a deleted one', () => {
    open('thread.html', 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose_your_ai_automation_niche_as_a/')
    const page = readRedditPage()
    if (page.kind !== 'thread') throw new Error(`read a ${page.kind}`)
    const answering = Object.fromEntries(page.comments.map((comment) => [comment.externalId, comment.parentId]))
    expect(answering['t1_19t2kl8mc88it']).toBe('t3_1y3ft7h')
    expect(answering['t1_19t2nest01']).toBe('t1_19t2kl8mc88it')
    expect(answering['t1_19t2nest02']).toBe('t1_19t2nest01')
    expect(answering).not.toHaveProperty('t1_19t2nest03')
    expect(page.comments).toHaveLength(12)
    // A reply's own words only, never those of the replies under it.
    expect(page.comments.find((comment) => comment.externalId === 't1_19t2nest01')).toEqual({
      externalId: 't1_19t2nest01',
      parentId: 't1_19t2kl8mc88it',
      author: 'form_builder_fan',
      text: 'Which retail problem did you start with?\nLogistics or invoices?',
      url: 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose_your_ai_automation_niche_as_a/19t2nest01/',
      postedAt: Date.parse('2026-11-23T15:40:00+00:00'),
    })
  })

  it('reads a subreddit’s rules as numbered text', () => {
    open('rules.html', 'https://old.reddit.com/r/n8n/about/rules/')
    const page = readRedditPage()
    if (page.kind !== 'rules') throw new Error(`read a ${page.kind}`)
    expect(page.rules).toMatch(/^1\. No Spam & No Clickbait\nYou are welcome to post often!/)
    expect(page.rules.split('\n\n')).toHaveLength(11)
  })

  it('lists what Reddit’s search found, posts only, with what a sweep needs to pick the new ones (a page built by hand)', () => {
    open('search.html', 'https://old.reddit.com/search?q=Jotform+alternative&sort=new&t=week')
    const page = readRedditPage()
    if (page.kind !== 'listing') throw new Error(`read a ${page.kind}`)
    // The subreddits group above the posts is no post, and a deleted post names no author.
    expect(page.posts.map((post) => post.externalId)).toEqual(['t3_1y4srch', 't3_1y4vers'])
    expect(page.posts[0]).toEqual({
      externalId: 't3_1y4srch',
      url: 'https://old.reddit.com/r/smallbusiness/comments/1y4srch/looking_for_a_jotform_alternative_that_chases/',
      title: 'Looking for a Jotform alternative that chases clients for missing documents',
      author: 'bookkeeper_jane',
      postedAt: Date.parse('2026-11-24T07:10:00+00:00'),
      comments: 7,
      score: 12,
      community: 'smallbusiness',
    })
    // A result that links to www.reddit.com is read on old.reddit, like every page.
    expect(page.posts[1]).toMatchObject({
      url: 'https://old.reddit.com/r/nocode/comments/1y4vers/jotform_vs_tally_for_an_intake_form/',
      comments: 1,
      score: 1,
      community: 'nocode',
    })
  })

  it('reads a search that found nothing as an empty list, and a search page laid out as a listing like a subreddit’s', () => {
    setURL('https://old.reddit.com/search?q=nothing+at+all&sort=new&t=week')
    document.documentElement.innerHTML =
      '<head><title>search results</title></head><body><div class="search-page"><p id="noresults" class="error">there doesn’t seem to be anything here</p></div></body>'
    expect(readRedditPage()).toEqual({ kind: 'listing', posts: [] })
    open('listing.html', 'https://old.reddit.com/search?q=n8n&sort=new&t=week')
    const page = readRedditPage()
    expect(page.kind === 'listing' && page.posts).toHaveLength(25)
  })

  it('says so when Reddit shows its challenge instead of the page', () => {
    setURL('https://old.reddit.com/r/n8n/new/')
    document.documentElement.innerHTML = '<head><title>Welcome to Reddit</title></head><body><div>Skip to main content</div></body>'
    expect(readRedditPage()).toEqual({ kind: 'unreadable', title: 'Welcome to Reddit' })
  })
})

describe('postComment', () => {
  const THREAD = 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose_your_ai_automation_niche_as_a/'

  it('fills the thread’s comment box and submits it, as the signed-in operator', () => {
    open('thread.html', THREAD)
    let submitted = ''
    document.querySelector('.commentarea > form.usertext')?.addEventListener('submit', (event) => {
      event.preventDefault()
      submitted = (document.querySelector('.commentarea > form.usertext textarea[name="text"]') as HTMLTextAreaElement).value
    })
    expect(postComment('Pick the one whose forms you understand.')).toEqual({ kind: 'submitted', user: 'stepradar_operator', before: [] })
    expect(submitted).toBe('Pick the one whose forms you understand.')
  })

  it('posts nothing where the operator’s comment is there already, however Reddit rendered its markdown', () => {
    open('thread.html', THREAD)
    addOwnComment(
      '<p>Try <strong>this</strong>:</p><ul><li>one</li><li>two</li></ul><p>See <a href="https://example.com">the docs</a>.</p>'
    )
    expect(postComment('Try **this**:\n\n- one\n- two\n\nSee [the docs](https://example.com).')).toEqual({
      kind: 'already',
      comment: { permalink: `${THREAD}own1/`, externalId: 't1_own1', text: 'Try this: one two See the docs.' },
    })
  })

  it('says the thread takes no comment where it shows no comment box', () => {
    open('thread.html', THREAD)
    document.querySelector('.commentarea > form.usertext')?.remove()
    expect(postComment('Hello')).toEqual({ kind: 'closed' })
  })
})

describe('findComment', () => {
  const THREAD = 'https://old.reddit.com/r/n8n/comments/1y3ft7h/how_did_you_choose_your_ai_automation_niche_as_a/'

  it('finds the comment once Reddit shows it, by the id that was not there before, or the error Reddit shows instead', () => {
    open('thread.html', THREAD)
    expect(findComment('stepradar_operator', [])).toEqual({ kind: 'waiting' })
    addOwnComment('<p>First.</p><p>Second, <em>rendered</em>.</p>')
    expect(findComment('stepradar_operator', ['t1_own1'])).toEqual({ kind: 'waiting' })
    expect(findComment('stepradar_operator', [])).toEqual({
      kind: 'found',
      comment: { permalink: `${THREAD}own1/`, externalId: 't1_own1', text: 'First. Second, rendered.' },
    })
    const limit = document.querySelector('.commentarea > form.usertext .error.RATELIMIT') as HTMLElement
    limit.textContent = 'you are doing that too much. try again in 9 minutes.'
    limit.style.display = ''
    expect(findComment('stepradar_operator', ['t1_own1'])).toEqual({
      kind: 'error',
      message: 'you are doing that too much. try again in 9 minutes.',
    })
  })
})

/** The operator's own comment, as old.reddit renders one once it is posted, its body as rendered HTML. */
function addOwnComment(html: string): void {
  const thing = document.createElement('div')
  thing.className = 'thing comment'
  thing.dataset.fullname = 't1_own1'
  thing.dataset.author = 'stepradar_operator'
  thing.dataset.permalink = '/r/n8n/comments/1y3ft7h/how_did_you_choose_your_ai_automation_niche_as_a/own1/'
  thing.innerHTML = `<div class="entry"><form><div class="usertext-body"><div class="md">${html}</div></div></form></div>`
  document.querySelector('.commentarea .sitetable')?.prepend(thing)
}
