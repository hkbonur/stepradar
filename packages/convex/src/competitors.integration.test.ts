import { DAY_MS } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { refusal } from './lib/errors'
import type { CommunityQuestion } from './providers/competitors'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

/**
 * The site as the tests read it: the questions its listing shows, by id, and
 * a refusal it answers with while `down` says so (ADR 0011).
 */
const site = vi.hoisted(() => ({
  questions: [] as CommunityQuestion[],
  down: null as string | null,
  pages: [] as string[],
  // Listed, but gone from the site or no one asking when read.
  passedOver: [] as string[],
}))

vi.mock('./providers/competitors/mock', () => ({
  mockCompetitorReader: () => ({
    name: 'test',
    pages: 2,
    async listing(page: number) {
      site.pages.push(`listing ${page}`)
      if (site.down !== null) throw refusal(site.down)
      // Ten a page, as Jotform lists them.
      return site.questions.slice((page - 1) * 10, page * 10).map(({ externalId, url }) => ({ externalId, url }))
    },
    async question(listed: { externalId: string }) {
      site.pages.push(listed.externalId)
      if (site.passedOver.includes(listed.externalId)) return null
      return site.questions.find((question) => question.externalId === listed.externalId) ?? null
    },
  }),
}))

type Test = ReturnType<typeof setup>

const NOW = Date.UTC(2026, 10, 24, 9)

function question(externalId: string, text: string, fields: Partial<CommunityQuestion> = {}): CommunityQuestion {
  return {
    externalId,
    url: `https://www.jotform.com/answers/${externalId}-a-question`,
    title: `Question ${externalId}`,
    text,
    author: { handle: `asker_${externalId}`, name: `asker_${externalId}` },
    profileUrl: null,
    postedAt: NOW - 3_600_000,
    ...fields,
  }
}

/** Someone stuck on a limit (the mock classifier keeps who says so), and someone asking where a setting is. */
const STUCK = 'Jotform cannot send the answers back into the run, so we poll a sheet as a workaround.'
const HOW_TO = 'Where do I change the colour of the submit button?'

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
  site.questions = []
  site.down = null
  site.pages = []
  site.passedOver = []
})

afterEach(() => {
  vi.useRealTimers()
})

async function workspaceWith(t: Test, competitors: string[]) {
  const account = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit' }))
  await t.run((ctx) => ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors, searchTerms: [] } }))
  return account
}

async function jotform(t: Test) {
  const [row] = (await t.query(api.private.competitors.list, { now: Date.now() })).filter((entry) => entry.site === 'jotform_answers')
  if (row === undefined) throw new Error('Jotform answers is not listed')
  return row
}

async function communityId(t: Test): Promise<Id<'competitorCommunities'>> {
  const row = await t.run((ctx) => ctx.db.query('competitorCommunities').first())
  if (row === null) throw new Error('no competitor community stored')
  return row._id
}

async function pass(t: Test, limit?: number) {
  return t.action(internal.internal.competitors.pass, { communityId: await communityId(t), ...(limit === undefined ? {} : { limit }) })
}

async function switchersInInbox(t: Test) {
  const view = await t.query(api.private.inbox.view, { now: Date.now() })
  return view.items.flatMap((item) => (item.kind === 'switcher' ? [item] : []))
}

describe('competitor communities', () => {
  it('lists each in Settings, off until the operator turns it on, which needs its competitor in the product profile', async () => {
    const t = setup()
    await workspaceWith(t, ['Typeform'])
    const listed = await t.query(api.private.competitors.list, { now: Date.now() })
    expect(listed.map((entry) => [entry.name, entry.enabled])).toEqual([
      ['Jotform answers', false],
      ['Typeform Community', false],
    ])
    expect(listed[0]?.cannotRead).toContain('Jotform is not among your product profile')
    await expect(t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })).rejects.toThrow(
      'Jotform is not among your product profile'
    )
    await t.mutation(api.private.competitors.setEnabled, { site: 'typeform_community', enabled: true })
    expect((await t.query(api.private.competitors.list, { now: Date.now() }))[1]).toMatchObject({ enabled: true, lastPass: null })
  })

  it('reads the new questions once each, keeps the stuck as switchers with no account, and counts what it read', async () => {
    const t = setup()
    await workspaceWith(t, ['Jotform'])
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })
    site.questions = [question('1', STUCK), question('2', HOW_TO)]
    expect(await pass(t)).toEqual({ read: 2, kept: 1 })

    const [row] = await switchersInInbox(t)
    expect(row).toMatchObject({ account: null, place: 'Jotform answers', title: 'asker_1 is stuck with Jotform' })
    const open = await t.query(api.private.inbox.item, { item: { kind: 'switcher', id: row?.id as Id<'switchers'> }, now: Date.now() })
    expect(open).toMatchObject({
      kind: 'switcher',
      account: null,
      who: 'asker_1',
      site: 'Jotform answers',
      profileUrl: null,
      switcher: { url: question('1', STUCK).url, quote: STUCK, stuckWith: { competitor: 'Jotform' } },
    })
    // The operator picks whose tone a message to them is in, from every account.
    expect(open?.kind === 'switcher' ? open.voices.map((voice) => voice.handle) : []).toEqual(['ada_automates'])

    // Read again with nothing new: no question is read twice, and nobody kept twice.
    site.pages = []
    expect(await pass(t)).toEqual({ read: 0, kept: 0 })
    expect(site.pages).toEqual(['listing 1', 'listing 2'])
    expect(await switchersInInbox(t)).toHaveLength(1)
    expect(await jotform(t)).toMatchObject({ counts: { read: 2, kept: 1 }, lastPass: { kind: 'read', read: 0, kept: 0 } })
  })

  it('reads at most a pass’s cap, newest listed first across pages, and leaves the rest for the next pass', async () => {
    const t = setup()
    await workspaceWith(t, ['Jotform'])
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })
    site.questions = Array.from({ length: 25 }, (_, index) => question(String(100 + index), HOW_TO))
    expect(await pass(t)).toEqual({ read: 20, kept: 0 })
    expect(site.pages.filter((page) => page.startsWith('listing'))).toEqual(['listing 1', 'listing 2'])
    // New questions come to the top of the listing; a pass stops paging once it has found enough.
    site.questions = [...Array.from({ length: 5 }, (_, index) => question(String(200 + index), HOW_TO)), ...site.questions]
    site.pages = []
    expect(await pass(t, 3)).toEqual({ read: 3, kept: 0 })
    expect(site.pages).toEqual(['listing 1', '200', '201', '202'])
  })

  it('remembers a question too old or passed over without reading it for a switcher', async () => {
    const t = setup()
    await workspaceWith(t, ['Jotform'])
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })
    site.questions = [question('7', STUCK, { postedAt: NOW - 20 * DAY_MS }), question('8', STUCK)]
    site.passedOver = ['8']
    expect(await pass(t)).toEqual({ read: 0, kept: 0 })
    expect(await switchersInInbox(t)).toHaveLength(0)
    site.pages = []
    expect(await pass(t)).toEqual({ read: 0, kept: 0 })
    expect(site.pages).toEqual(['listing 1', 'listing 2'])
  })

  it('shows a failed pass in the inbox with what to do, until a pass reads again; turned off, it shows nothing', async () => {
    const t = setup()
    await workspaceWith(t, ['Jotform'])
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })
    site.down = 'Jotform answers could not be read: it answered 503. The next pass tries again.'
    expect(await pass(t)).toEqual({ failed: site.down })
    const blockers = async () => (await t.query(api.private.inbox.view, { now: Date.now() })).blockers.filter((b) => b.kind === 'community')
    expect(await blockers()).toEqual([
      { kind: 'community', title: 'Reading Jotform answers failed', text: site.down, site: 'jotform_answers' },
    ])

    // Retry reads it again; the blocker closes once a pass reads.
    site.down = null
    site.questions = [question('1', HOW_TO)]
    await t.mutation(api.private.competitors.readNow, { site: 'jotform_answers' })
    await t.finishAllScheduledFunctions(() => {})
    expect(await blockers()).toEqual([])

    site.down = 'Jotform answers could not be read: it answered 503. The next pass tries again.'
    await pass(t)
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: false })
    expect(await blockers()).toEqual([])
    await expect(t.mutation(api.private.competitors.readNow, { site: 'jotform_answers' })).rejects.toThrow('Turn it on in Settings first.')
  })

  it('refuses a pass once the competitor left the product profile, and the schedule reads only what is on', async () => {
    const t = setup()
    const account = await workspaceWith(t, ['Jotform'])
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })
    await t.run((ctx) => ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: [], searchTerms: [] } }))
    expect(await pass(t)).toEqual({ failed: expect.stringContaining('Jotform is not among your product profile') })

    await t.run((ctx) => ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Jotform'], searchTerms: [] } }))
    site.questions = [question('1', STUCK)]
    await t.mutation(internal.internal.competitors.readAll, {})
    await t.finishAllScheduledFunctions(() => {})
    expect(await switchersInInbox(t)).toHaveLength(1)
  })

  it('drafts a message to a switcher with no account in the tone and affiliation line of the account the operator picks', async () => {
    const t = setup()
    const account = await workspaceWith(t, ['Jotform'])
    await t.mutation(api.private.competitors.setEnabled, { site: 'jotform_answers', enabled: true })
    site.questions = [question('1', STUCK)]
    await pass(t)
    const [row] = await switchersInInbox(t)
    const switcherId = row?.id as Id<'switchers'>
    await expect(t.action(api.private.switchers.draftMessage, { switcherId })).rejects.toThrow(
      'Pick the account whose tone the message is in.'
    )
    const text = await t.action(api.private.switchers.draftMessage, { switcherId, voiceId: account._id })
    expect(text).toContain(account.affiliationLine)
  })
})
