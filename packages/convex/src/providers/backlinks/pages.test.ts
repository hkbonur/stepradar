import { afterEach, describe, expect, it, vi } from 'vitest'
import { politePages } from './pages'

const ARTICLE = `<html><body><h1>The best tools</h1><p>${'A long list of tools people use. '.repeat(10)}</p></body></html>`

/** Answers each address as the map says: a status, a body and a type; anything else is a 404. */
function serve(pages: Record<string, { status: number; body?: string; type?: string }>) {
  vi.stubGlobal('fetch', async (url: string) => {
    const page = pages[url] ?? { status: 404 }
    return new Response(page.body ?? '', { status: page.status, headers: { 'content-type': page.type ?? 'text/html' } })
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a backlink’s page read politely (ADR 0014, decision 4)', () => {
  it('reads what robots.txt lets every visitor read, and turns away the rest for good', async () => {
    serve({
      'https://a.example/robots.txt': { status: 200, body: 'User-agent: *\nDisallow: /private', type: 'text/plain' },
      'https://a.example/list': { status: 200, body: ARTICLE },
    })
    const read = politePages(0)
    expect(await read('https://a.example/list')).toMatchObject({ kind: 'read', html: ARTICLE })
    expect(await read('https://a.example/private/list')).toEqual({ kind: 'unreadable', why: 'its robots.txt asks visitors not to read it' })
  })

  it('leaves for the next pass a site that does not answer now, and turns away an empty shell for good', async () => {
    serve({
      'https://busy.example/list': { status: 503 },
      'https://shell.example/app': { status: 200, body: '<html><body><div id="root"></div></body></html>' },
    })
    const read = politePages(0)
    expect(await read('https://busy.example/list')).toEqual({ kind: 'not_now', why: 'it answered 503' })
    expect(await read('https://shell.example/app')).toEqual({ kind: 'unreadable', why: 'it shows almost no text without JavaScript' })
  })
})
