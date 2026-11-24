import { MATCH_WINDOW_MS, type AccountItem } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import { instantAt } from './core/dates'
import { postedLately } from './core/replies'
import { mockActivity } from './providers/platforms/mock/activity'
import { HEARD_FIT, TIMEZONE, insertAccount } from '../test/fixtures'
import { repliesOf } from '../test/replies'
import { setup } from '../test/setup'

// The mock reader lists the mock activity as the account's own items; each test says which posts the operator made.
vi.mock('./providers/platforms/mock/activity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./providers/platforms/mock/activity')>()
  return { ...actual, mockActivity: vi.fn(actual.mockActivity) }
})

type Test = ReturnType<typeof setup>

const HOUR = 3_600_000
const NOW = instantAt('2026-10-14', 12, TIMEZONE)
const DRAFT = 'Cap the retries at three and alert on the last one, so a failing webhook never runs twice.'

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.mocked(mockActivity).mockReset()
})

/** What the operator posted, as the account's platform reader lists it. */
function postedByOperator(items: AccountItem[]): void {
  vi.mocked(mockActivity).mockReturnValue(items)
}

function own(overrides: Partial<AccountItem> & Pick<AccountItem, 'externalId'>): AccountItem {
  return {
    parts: ['Honestly? Idempotency keys. We dedupe on the event id in Postgres.'],
    postedAt: NOW - HOUR,
    parentId: '7',
    url: `https://community.n8n.io/t/webhook-retries/${overrides.externalId}`,
    community: 'Questions',
    ...overrides,
  }
}

/** A reply draft waiting for the operator, answering `inReplyTo`. */
async function insertDraft(t: Test, account: Doc<'accounts'>, fields: Partial<Doc<'replies'>> = {}): Promise<Id<'replies'>> {
  return t.run((ctx) =>
    ctx.db.insert('replies', {
      accountId: account._id,
      origin: 'search',
      inReplyTo: '7',
      thread: {
        url: 'https://community.n8n.io/t/webhook-retries/7',
        title: 'Webhooks',
        text: 'Retries?',
        postedAt: NOW - 5 * HOUR,
        author: null,
        reach: null,
        community: 'Questions',
      },
      fit: HEARD_FIT,
      status: 'draft',
      text: DRAFT,
      operatorAsked: false,
      heardAt: NOW - 3 * HOUR,
      writtenAt: NOW - 2 * HOUR,
      mock: true,
      ...fields,
    })
  )
}

async function match(t: Test, account: Doc<'accounts'>) {
  return t.action(internal.internal.match.match, { accountId: account._id })
}

/** An account on the n8n Community, whose reader lists its posts. */
async function onForum(t: Test): Promise<Doc<'accounts'>> {
  return t.run((ctx) => insertAccount(ctx, { handle: 'nora' }))
}

describe('the match', () => {
  it('finds the comment the operator wrote from a draft, and keeps every item read, once', async () => {
    const t = setup()
    const account = await onForum(t)
    const replyId = await insertDraft(t, account)
    const comment = own({ externalId: '7/3' })
    const topic = own({ externalId: '40', parentId: null, parts: ['My weekend workflow'], community: 'Built with n8n' })
    postedByOperator([comment, topic])

    expect(await match(t, account)).toEqual({ replies: 1, stored: 2, answered: 0 })
    // The operator rewrote it in their own words, as the forum asks: the reply keeps what went out.
    const found = await t.run((ctx) => ctx.db.get(replyId))
    expect(found).toMatchObject({
      status: 'posted',
      text: comment.parts[0],
      posted: {
        kind: 'found',
        at: comment.postedAt,
        externalId: '7/3',
        url: 'https://community.n8n.io/t/webhook-retries/7/3',
      },
    })
    // Both items are kept; the topic, which no draft points at, was posted without a draft.
    const items = await t.run((ctx) => ctx.db.query('accountItems').collect())
    expect(items.map((row) => [row.externalId, row.parentId ?? null, row.community]).sort()).toEqual([
      ['40', null, 'Built with n8n'],
      ['7/3', '7', 'Questions'],
    ])

    // Run again: what was found stays found, and nothing is stored twice.
    expect(await match(t, account)).toEqual({ replies: 0, stored: 0, answered: 0 })
  })

  it('keeps the words that went out, which the writer reads next time', async () => {
    const t = setup()
    const account = await onForum(t)
    const replyId = await insertDraft(t, account, { inReplyTo: '18' })
    postedByOperator([own({ externalId: '18/2', parentId: '18', parts: [DRAFT.replace('three', 'five')], url: null, community: null })])
    await match(t, account)
    expect((await t.run((ctx) => ctx.db.get(replyId)))?.status).toBe('posted')
    expect(await t.run((ctx) => postedLately(ctx, account._id))).toEqual([DRAFT.replace('three', 'five')])
  })

  it('fills in a reply marked posted without a link once it sees the comment, and asks for the link of a draft opened two days ago', async () => {
    const t = setup()
    const account = await onForum(t)
    const replyId = await insertDraft(t, account)
    postedByOperator([])
    await t.mutation(api.private.replies.markPosted, { replyId, text: DRAFT })
    expect(await match(t, account)).toMatchObject({ replies: 0 })
    postedByOperator([own({ externalId: '7/4', postedAt: Date.now() - HOUR })])
    expect(await match(t, account)).toMatchObject({ replies: 1 })
    expect(await t.run((ctx) => ctx.db.get(replyId))).toMatchObject({
      status: 'posted',
      posted: { kind: 'found', externalId: '7/4', at: Date.now() - HOUR },
    })

    // A draft the operator opened and the match has not found: it keeps waiting, and asks for its link after two days.
    const opened = await insertDraft(t, account, { inReplyTo: '8', openedAt: NOW })
    vi.setSystemTime(NOW + MATCH_WINDOW_MS + HOUR)
    const page = await repliesOf(t, account)
    expect(page.waiting).toMatchObject([{ _id: opened, asksForLink: true }])
  })

  it('looks only on accounts whose reader lists their posts and that have a reply draft waiting or something posted lately', async () => {
    const t = setup()
    const withDraft = await onForum(t)
    await insertDraft(t, withDraft)
    const withPosted = await onForum(t)
    await insertDraft(t, withPosted, { status: 'posted', posted: { kind: 'said', at: NOW - HOUR } })
    const longAgo = await onForum(t)
    await insertDraft(t, longAgo, { status: 'posted', posted: { kind: 'said', at: NOW - MATCH_WINDOW_MS - HOUR } })
    await onForum(t)
    // The backend's Reddit reader lists nothing: a Reddit reply is posted by Submit.
    const reddit = await t.run((ctx) => insertAccount(ctx, { platform: 'reddit', handle: 'nora_builds' }))
    await insertDraft(t, reddit)
    await t.mutation(internal.internal.schedule.match, {})
    const jobs = await t.run((ctx) => ctx.db.query('jobs').collect())
    expect(jobs.map((job) => [job.kind, job.accountId])).toEqual([
      ['match', withDraft._id],
      ['match', withPosted._id],
    ])
  })
})
