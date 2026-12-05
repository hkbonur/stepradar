import { STEPRADAR_PROTOCOL } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { backend } from '../src/backend'

afterEach(() => vi.unstubAllGlobals())

describe('backend', () => {
  it('claims with the token and the protocol, and returns what to read', async () => {
    const ask = { kind: 'read_subreddit', subreddit: 'n8n', since: 0, limit: 10, known: [], rules: false }
    const fetch = vi.fn(async () => Response.json({ request: { id: 'r1', ask } }))
    vi.stubGlobal('fetch', fetch)
    const request = await backend({ url: 'http://127.0.0.1:3221/', token: 'secret' }).claim()
    expect(request).toEqual({ id: 'r1', ask })
    expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:3221/extension/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer secret', 'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL) },
      body: '{}',
      signal: expect.any(AbortSignal),
    })
  })

  it('fails with the backend’s own words', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('This token is not the one Stepradar made last: copy it again from the studio.', { status: 401 }))
    )
    await expect(backend({ url: 'http://127.0.0.1:3221', token: 'old' }).claim()).rejects.toThrow(
      'This token is not the one Stepradar made last'
    )
  })
})
