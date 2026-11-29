// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readLinkedInSearch, readXSearch } from '../src/feed-page'

/** happy-dom's own controls on the test window, which its types do not put on `window`. */
function setURL(url: string): void {
  ;(window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url)
}

/** Shows a search page rebuilt from the live site's structure at its URL. */
function open(fixture: string, url: string): void {
  setURL(url)
  document.documentElement.innerHTML = readFileSync(join(import.meta.dirname, 'fixtures', fixture), 'utf-8')
}

describe('readXSearch', () => {
  it('reads each post on X’s search whole, by its status link, its time and its likes, and leaves out a promoted one', async () => {
    open('x-search.html', 'https://x.com/search?q=%22Tally%20alternative%22&f=live')
    const page = await readXSearch(0)
    if (page.kind !== 'results') throw new Error(`read ${page.kind}`)
    expect(page.posts.map((post) => post.externalId)).toEqual(['2125643364414488587', '2125600000000000001', '2125500000000000002'])
    expect(page.posts[0]).toEqual({
      externalId: '2125643364414488587',
      url: 'https://x.com/mara_builds/status/2125643364414488587',
      text: 'Looking for a Tally alternative that sends answers straight into n8n. Anyone?',
      author: { handle: 'mara_builds', name: 'Mara Lind' },
      postedAt: Date.parse('2026-11-25T17:30:45.000Z'),
      reach: 12,
    })
  })

  it('counts likes from the label, not the shortened number, a liked post too', async () => {
    open('x-search.html', 'https://x.com/search?q=x&f=live')
    const page = await readXSearch(0)
    if (page.kind !== 'results') throw new Error(`read ${page.kind}`)
    expect(page.posts[1]?.reach).toBe(1204)
  })

  it('reads a quoting post’s own words and time, not the quoted one’s', async () => {
    open('x-search.html', 'https://x.com/search?q=x&f=live')
    const page = await readXSearch(0)
    if (page.kind !== 'results') throw new Error(`read ${page.kind}`)
    expect(page.posts[2]).toMatchObject({
      text: 'Is this the one? Asking for my intake forms.',
      postedAt: Date.parse('2026-11-24T20:00:00.000Z'),
    })
  })

  it('says when X shows its sign-in page, and when it shows something else', async () => {
    setURL('https://x.com/i/flow/login')
    document.documentElement.innerHTML = '<body></body>'
    expect(await readXSearch(0)).toEqual({ kind: 'signed-out' })
    setURL('https://x.com/home')
    document.documentElement.innerHTML = '<head><title>Home / X</title></head><body></body>'
    expect(await readXSearch(0)).toEqual({ kind: 'unreadable', title: 'Home / X' })
  })
})

describe('readLinkedInSearch', () => {
  it('reads each post by its urn, its time from its id, its author and its reactions, whatever language the page is in', async () => {
    open('linkedin-search.html', 'https://www.linkedin.com/search/results/content/?keywords=%22Tally%20alternative%22')
    const page = await readLinkedInSearch(0)
    if (page.kind !== 'results') throw new Error(`read ${page.kind}`)
    expect(page.posts).toEqual([
      {
        externalId: 'urn:li:share:7531409129840062521',
        url: 'https://www.linkedin.com/feed/update/urn:li:share:7531409129840062521/',
        text: 'Which Tally alternative do you use for client intake? Ours breaks every time a client uploads a file.',
        author: { handle: 'company/acme-forms', name: 'Acme Forms' },
        postedAt: Date.UTC(2026, 10, 25, 17, 31, 3, 369),
        reach: 7,
      },
      {
        externalId: 'urn:li:ugcPost:7513685251323855526',
        url: 'https://www.linkedin.com/feed/update/urn:li:ugcPost:7513685251323855526/',
        text: 'Choosing a Tally alternative should not be about price alone. Here is what we looked at.',
        author: { handle: 'nora-ops-12ab', name: 'Nora Ops' },
        postedAt: Date.UTC(2026, 9, 7, 19, 42, 41, 437),
        reach: 0,
      },
    ])
  })

  it('says when LinkedIn shows its sign-in wall', async () => {
    setURL('https://www.linkedin.com/authwall?trk=x')
    document.documentElement.innerHTML = '<body></body>'
    expect(await readLinkedInSearch(0)).toEqual({ kind: 'signed-out' })
  })
})
