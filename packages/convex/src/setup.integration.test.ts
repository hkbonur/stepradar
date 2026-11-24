import { STEPRADAR_PROTOCOL, emptySponsorProfile } from '@stepradar/shared'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './_generated/api'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type T = ReturnType<typeof setup>

const PRODUCT = {
  sponsorName: 'Ledgerly',
  sponsorUrl: 'https://app.ledgerly.example',
  sponsorPitch: 'Bookkeeping that categorises every receipt for you.',
  sponsorProfile: emptySponsorProfile(),
  timezone: 'Europe/Oslo',
}

function progress(t: T, accountId?: Awaited<ReturnType<typeof insertAccount>>['_id']) {
  return t.query(api.private.setup.progress, { now: Date.now(), ...(accountId === undefined ? {} : { accountId }) })
}

/** The extension asking for work, as it does every minute while Chrome runs. */
async function extensionClaims(t: T) {
  const token = await t.action(api.private.extension.createToken, {})
  const headers = {
    'Content-Type': 'application/json',
    'X-Stepradar-Protocol': String(STEPRADAR_PROTOCOL),
    Authorization: `Bearer ${token}`,
  }
  return (await t.fetch('/extension/claim', { method: 'POST', headers, body: '{}' })).json()
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the setup as Stepradar sees it', () => {
  it('starts with nothing set up, then sees the product, a session and the extension', async () => {
    const t = setup()
    expect(await progress(t)).toMatchObject({
      product: false,
      session: { needed: false, listening: false, lastSeenAt: null, waiting: 0 },
      extension: { lastClaimAt: null },
      account: null,
    })

    await t.mutation(api.private.workspace.create, PRODUCT)
    await t.mutation(api.private.model.claim, {})
    await extensionClaims(t)
    expect(await progress(t)).toMatchObject({
      product: true,
      session: { listening: true, lastSeenAt: expect.any(Number) },
      extension: { lastClaimAt: expect.any(Number) },
    })
  })

  it('says the session is needed in real mode, and gone once it has not asked for two minutes', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    await t.mutation(api.private.model.claim, {})
    const later = await t.query(api.private.setup.progress, { now: Date.now() + 3 * 60_000 })
    expect(later.session).toMatchObject({ needed: true, listening: false, lastSeenAt: expect.any(Number) })
  })

  it('follows the oldest account unless the studio names one, with where it listens and whether it was ever swept', async () => {
    const t = setup()
    const first = await t.run(async (ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'ada_builds' }))
    const second = await t.run(async (ctx) => insertAccount(ctx, { handle: 'ada' }))
    expect((await progress(t)).account).toMatchObject({ _id: first._id, listensIn: [], listened: false, reads: [], jobs: [] })
    expect((await progress(t, second._id)).account).toMatchObject({ _id: second._id, platform: 'forum', listened: false })
    const named = await t.query(api.private.setup.progress, { now: Date.now(), accountId: 'not an account' })
    expect(named.account).toBeNull()
  })

  it("shows a first listen in mock mode as the sweep's job, with what it read and kept once done", async () => {
    const t = setup()
    const account = await t.run(async (ctx) => insertAccount(ctx))
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    expect((await progress(t)).account).toMatchObject({ listened: true, reads: [], jobs: [{ status: 'queued' }] })

    await t.finishAllScheduledFunctions(() => {})
    const [job] = (await progress(t)).account?.jobs ?? []
    expect(job).toMatchObject({ status: 'done', error: null })
    expect(job?.read).toEqual(expect.any(Number))
    expect(job?.kept).toEqual(expect.any(Number))
  })

  it('shows a first listen on Reddit in real mode as each subreddit the extension is asked to read, then its search', async () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    const t = setup()
    const account = await t.run(async (ctx) => {
      const inserted = await insertAccount(ctx, { platform: 'reddit' })
      await ctx.db.patch(inserted._id, { listensIn: ['n8n', 'nocode'] })
      return inserted
    })
    await t.mutation(api.private.replies.listenNow, { accountId: account._id })
    expect((await progress(t)).account).toMatchObject({
      listened: true,
      reads: [
        { subreddit: 'n8n', status: 'queued', error: null },
        { subreddit: 'nocode', status: 'queued', error: null },
        { subreddit: null, status: 'queued', error: null },
      ],
      jobs: [],
    })

    await extensionClaims(t)
    const reads = (await progress(t)).account?.reads ?? []
    expect(reads.map((read) => read.status).sort()).toEqual(['claimed', 'queued', 'queued'])

    // Hours later, a read the extension still holds or has not taken is still shown: it still waits on it.
    const later = await t.query(api.private.setup.progress, { now: Date.now() + 2 * 60 * 60_000 })
    expect(later.account?.reads.map((read) => read.status).sort()).toEqual(['claimed', 'queued', 'queued'])
  })
})
