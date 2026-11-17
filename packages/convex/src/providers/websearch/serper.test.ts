import { afterEach, describe, expect, it, vi } from 'vitest'
import { serperSearch } from './serper'

/** Serper's answer as its samples show it; no live key checked this shape (docs/plan.md, slice 43). */
function stubSerper(body: unknown, status = 200) {
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Serper web search', () => {
  it('asks Google for the query on the key, this week or as it ranks, and reads the organic results', async () => {
    const fetch = stubSerper({
      searchParameters: { q: '"Typeform" alternative site:reddit.com' },
      organic: [
        {
          title: 'Typeform alternative for client intake?',
          link: 'https://www.reddit.com/r/smallbusiness/comments/abc123/typeform_alternative/',
          snippet: 'We need file uploads and reminders...',
          position: 1,
          date: '3 days ago',
        },
        { title: 'Best form builders', link: 'https://example.com/best', position: 2 },
      ],
    })
    const results = await serperSearch({ SERPER_API_KEY: 'serper-test-key' }).search({
      q: '"Typeform" alternative site:reddit.com',
      within: 'week',
      limit: 10,
    })
    expect(results).toEqual([
      {
        url: 'https://www.reddit.com/r/smallbusiness/comments/abc123/typeform_alternative/',
        title: 'Typeform alternative for client intake?',
        snippet: 'We need file uploads and reminders...',
        rank: 1,
        date: '3 days ago',
      },
      { url: 'https://example.com/best', title: 'Best form builders', snippet: '', rank: 2, date: null },
    ])
    const [url, init] = fetch.mock.calls[0] ?? []
    expect(url).toBe('https://google.serper.dev/search')
    expect(new Headers(init?.headers).get('X-API-KEY')).toBe('serper-test-key')
    expect(JSON.parse(String(init?.body))).toEqual({ q: '"Typeform" alternative site:reddit.com', num: 10, tbs: 'qdr:w' })
  })

  it('asks with no time limit for threads as they rank, reads no results as none, and says when Google fails', async () => {
    const fetch = stubSerper({ searchParameters: {} })
    const search = serperSearch({ SERPER_API_KEY: 'serper-test-key' })
    expect(await search.search({ q: 'x site:reddit.com', within: 'any', limit: 10 })).toEqual([])
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({ q: 'x site:reddit.com', num: 10 })
    stubSerper({ message: 'Unauthorized' }, 403)
    await expect(search.search({ q: 'x', within: 'any', limit: 10 })).rejects.toThrow('The web search failed: 403')
  })

  it('refuses without the key, naming it', async () => {
    await expect(serperSearch({}).search({ q: 'x', within: 'any', limit: 10 })).rejects.toThrow('The Serper API key is not set')
  })
})
