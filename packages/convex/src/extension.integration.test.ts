import { STEPRADAR_PROTOCOL, type ReadSubredditAsk } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import { api } from './_generated/api'
import { askExtension } from './core/requests'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

const ASK: ReadSubredditAsk = { subreddit: 'n8n', since: 0, limit: 10, known: [], rules: true }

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
  discussion: [],
}

type T = ReturnType<typeof setup>

/** A call from the extension: its token, its protocol, and a JSON body. */
function call(t: T, path: string, token: string | null, body: unknown = {}, protocol = STEPRADAR_PROTOCOL) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Stepradar-Protocol': String(protocol) }
  if (token !== null) headers.Authorization = `Bearer ${token}`
  return t.fetch(path, { method: 'POST', headers, body: JSON.stringify(body) })
}

async function withRequest(t: T) {
  await t.run(async (ctx) => {
    const account = await insertAccount(ctx, { platform: 'reddit' })
    await askExtension(ctx, account._id, { kind: 'read_subreddit', ...ASK }, Date.now())
  })
}

describe('the extension over HTTP', () => {
  it('refuses a call without the token the studio made', async () => {
    const t = setup()
    await withRequest(t)
    expect((await call(t, '/extension/claim', null)).status).toBe(401)
    expect((await call(t, '/extension/claim', 'guessed')).status).toBe(401)
  })

  it('hands the extension what to read, once, with the token', async () => {
    const t = setup()
    await withRequest(t)
    const token = await t.action(api.private.extension.createToken, {})
    const first = await call(t, '/extension/claim', token)
    expect(first.status).toBe(200)
    const claimed = await first.json()
    expect(claimed.request.ask).toEqual({ kind: 'read_subreddit', ...ASK })
    expect(await (await call(t, '/extension/claim', token)).json()).toEqual({ request: null })
  })

  it('takes an answer that holds what was asked, and refuses one that does not, naming the field', async () => {
    const t = setup()
    await withRequest(t)
    const token = await t.action(api.private.extension.createToken, {})
    const { request } = await (await call(t, '/extension/claim', token)).json()

    const wrong = await call(t, '/extension/answer', token, {
      requestId: request.id,
      answer: { posts: [{ ...POST, externalId: 't1_x' }], rules: null },
    })
    expect(wrong.status).toBe(400)
    expect(await wrong.text()).toMatch(/externalId/)

    const right = await call(t, '/extension/answer', token, { requestId: request.id, answer: { posts: [POST], rules: 'Be kind.' } })
    expect(right.status).toBe(200)
    const again = await call(t, '/extension/answer', token, { requestId: request.id, answer: { posts: [POST], rules: 'Be kind.' } })
    expect(again.status).toBe(409)
    expect(await again.text()).toMatch(/answered already/)
  })

  it('takes why the extension could not read', async () => {
    const t = setup()
    await withRequest(t)
    const token = await t.action(api.private.extension.createToken, {})
    const { request } = await (await call(t, '/extension/claim', token)).json()
    const empty = await call(t, '/extension/fail', token, { requestId: request.id })
    expect(empty.status).toBe(400)
    expect(await empty.text()).toMatch(/error/)
    expect((await call(t, '/extension/fail', token, { requestId: request.id, error: 'Reddit showed a challenge' })).status).toBe(200)
    const stored = await t.run(async (ctx) => ctx.db.query('requests').first())
    expect(stored?.status).toMatchObject({ kind: 'failed', error: 'Reddit showed a challenge' })
  })

  it('refuses an extension that speaks another protocol, and a token the studio replaced', async () => {
    const t = setup()
    await withRequest(t)
    const old = await t.action(api.private.extension.createToken, {})
    const outdated = await call(t, '/extension/claim', old, {}, STEPRADAR_PROTOCOL + 1)
    expect(outdated.status).toBe(426)
    expect(await outdated.text()).toMatch(/protocol/)
    await t.action(api.private.extension.createToken, {})
    expect((await call(t, '/extension/claim', old)).status).toBe(401)
  })

  it('tells the studio when a token was made and when the extension last asked for work, never the token', async () => {
    const t = setup()
    expect(await t.query(api.private.extension.status, {})).toMatchObject({ tokenMadeAt: null, lastClaimAt: null })
    const token = await t.action(api.private.extension.createToken, {})
    await call(t, '/extension/claim', token)
    const status = await t.query(api.private.extension.status, {})
    expect(status.tokenMadeAt).toEqual(expect.any(Number))
    expect(status.lastClaimAt).toEqual(expect.any(Number))
    expect(JSON.stringify(status)).not.toContain(token)
  })
})
