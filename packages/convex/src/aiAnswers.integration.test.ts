import { DAY_MS } from '@stepradar/shared'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { insertAccount } from '../test/fixtures'
import { setup } from '../test/setup'

type Test = ReturnType<typeof setup>

/** A workspace with a profile to propose from (Formstep, the fixtures' sponsor). */
async function workspace(t: Test): Promise<Id<'workspaces'>> {
  return t.run(async (ctx) => {
    const account = await insertAccount(ctx)
    await ctx.db.patch(account.workspaceId, { sponsorProfile: { competitors: ['Tally', 'Jotform'], searchTerms: ['intake forms'] } })
    return account.workspaceId
  })
}

const QUESTIONS = ['What is the best intake form tool?', 'What is a good alternative to Tally?', 'How do I collect client documents?']

/** A workspace with three AI questions saved. */
async function withQuestions(t: Test): Promise<Id<'workspaces'>> {
  const workspaceId = await workspace(t)
  await t.mutation(api.private.aiAnswers.setQuestions, { questions: QUESTIONS })
  return workspaceId
}

/** A pass running in real mode, on a request the extension claimed (real mode refuses to start one until protocol 8). */
async function runningPass(t: Test, workspaceId: Id<'workspaces'>, questions: string[]): Promise<Id<'requests'>> {
  return t.run(async (ctx) => {
    const requestId = await ctx.db.insert('requests', {
      ask: { kind: 'read_ai_overview', questions },
      status: { kind: 'claimed', at: Date.now() },
      createdAt: Date.now(),
    })
    await ctx.db.patch(workspaceId, { aiAnswerPass: { kind: 'running', startedAt: Date.now(), requestId } })
    return requestId
  })
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-05T09:00:00Z'), toFake: ['Date'], shouldAdvanceTime: true })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('AI questions (ADR 0015, decision 2)', () => {
  it('proposes from the profile and stores nothing', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    const proposal = await t.action(api.private.aiAnswers.proposeQuestions, {})
    expect(proposal.questions).toEqual([
      'What is the best intake forms for a small team?',
      'What is a good alternative to Tally?',
      'What is a good alternative to Jotform?',
    ])
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.aiQuestions).toBeUndefined()
  })

  it('saves what the operator wrote, each once, and refuses past ten', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    expect(await t.mutation(api.private.aiAnswers.setQuestions, { questions: ['Which form tool?', ' which  form tool? ', ''] })).toBe(1)
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.aiQuestions).toEqual(['Which form tool?'])
    const many = Array.from({ length: 11 }, (_, index) => `question ${index}`)
    await expect(t.mutation(api.private.aiAnswers.setQuestions, { questions: many })).rejects.toThrow('Keep to 10 AI questions.')
  })
})

describe('an AI answer pass (ADR 0015, decisions 1, 3 to 5)', () => {
  it('asks every question, reads by code what each AI Overview names, and keeps no AI Overview as such', async () => {
    const t = setup()
    await withQuestions(t)
    await t.mutation(api.private.aiAnswers.ask, {})
    const view = await t.query(api.private.aiAnswers.list, { now: Date.now() })
    expect(view.pass).toMatchObject({ kind: 'read', asked: 3, shown: 2, named: 1 })
    const [first, second, third] = view.questions
    expect(first?.answers[0]?.overview).toMatchObject({ kind: 'shown', namesSponsor: false, competitorsNamed: ['Tally', 'Jotform'] })
    expect(second?.answers[0]?.overview).toMatchObject({ kind: 'shown', namesSponsor: true })
    expect(third?.answers[0]?.overview).toEqual({ kind: 'none' })
    expect(view.nextAt).toBe(Date.now() + 7 * DAY_MS)
  })

  it('refuses without questions, and while a backlink pass waits on Google', async () => {
    const t = setup()
    const workspaceId = await workspace(t)
    await expect(t.mutation(api.private.aiAnswers.ask, {})).rejects.toThrow('Save some AI questions first.')
    await t.mutation(api.private.aiAnswers.setQuestions, { questions: QUESTIONS })
    await t.run(async (ctx) => {
      const requestId = await ctx.db.insert('requests', {
        ask: { kind: 'search_google', queries: ['best intake forms tools'], passOver: [], known: [] },
        status: { kind: 'queued' },
        createdAt: Date.now(),
      })
      await ctx.db.patch(workspaceId, { backlinkPass: { kind: 'running', startedAt: Date.now(), requestId } })
    })
    await expect(t.mutation(api.private.aiAnswers.ask, {})).rejects.toThrow('The backlink pass is reading Google now.')
  })

  it('keeps what the extension read for the pass waiting on it', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const requestId = await runningPass(t, workspaceId, QUESTIONS.slice(0, 2))
    await t.mutation(internal.internal.extension.answer, {
      requestId,
      answer: {
        questions: [
          {
            question: QUESTIONS[0],
            overview: {
              text: 'Formstep and Tally both do this.',
              citations: [{ title: 'Best tools', link: { kind: 'resolved', url: 'https://lists.example/best' } }],
            },
          },
          { question: QUESTIONS[1], overview: null },
        ],
      },
    })
    const view = await t.query(api.private.aiAnswers.list, { now: Date.now() })
    expect(view.pass).toMatchObject({ kind: 'read', asked: 2, shown: 1, named: 1 })
    expect(view.questions[0]?.answers[0]?.overview).toEqual({
      kind: 'shown',
      text: 'Formstep and Tally both do this.',
      namesSponsor: true,
      competitorsNamed: ['Tally'],
      citations: [{ title: 'Best tools', link: { kind: 'resolved', url: 'https://lists.example/best' }, standing: { kind: 'open' } }],
    })
    expect(view.questions[2]?.answers).toEqual([])
  })

  it('fails the pass when the extension leaves out a question it was asked, never reading it as no AI Overview', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const requestId = await runningPass(t, workspaceId, QUESTIONS.slice(0, 2))
    await t.mutation(internal.internal.extension.answer, { requestId, answer: { questions: [{ question: QUESTIONS[0], overview: null }] } })
    const view = await t.query(api.private.aiAnswers.list, { now: Date.now() })
    expect(view.pass).toMatchObject({ kind: 'failed', error: `The extension read no AI Overview for "${QUESTIONS[1]}", which was asked.` })
    expect(view.questions.every((question) => question.answers.length === 0)).toBe(true)
  })

  it('fails with the extension’s words, and shows it as a blocker with Retry until a pass reads', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const requestId = await runningPass(t, workspaceId, QUESTIONS)
    await t.mutation(internal.internal.extension.fail, { requestId, error: 'Allow Stepradar in Incognito in chrome://extensions' })
    const blocked = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(blocked.blockers).toContainEqual({
      kind: 'ai_answers',
      title: 'Reading AI answers failed',
      text: 'Allow Stepradar in Incognito in chrome://extensions',
    })
    await t.mutation(api.private.aiAnswers.ask, {})
    const cleared = await t.query(api.private.inbox.view, { now: Date.now() })
    expect(cleared.blockers.some((blocker) => blocker.kind === 'ai_answers')).toBe(false)
  })
})

describe('the weekly passes, kept apart (ADR 0015, decisions 3 and 4)', () => {
  it('asks once a week, and waits six hours after a backlink pass, and the backlink pass after it', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const backlinkPassAt = Date.now() - 3_600_000
    await t.run(async (ctx) => {
      await ctx.db.patch(workspaceId, {
        backlinkSearches: ['best intake forms tools'],
        backlinkPass: { kind: 'read', at: backlinkPassAt, searched: 1, read: 0, kept: 0, unresolved: 0 },
      })
    })
    await t.mutation(internal.internal.aiAnswers.weekly, {})
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.aiAnswerPass).toBeUndefined()

    vi.setSystemTime(Date.now() + 6 * 3_600_000)
    await t.mutation(internal.internal.aiAnswers.weekly, {})
    const asked = (await t.run(async (ctx) => ctx.db.get(workspaceId)))?.aiAnswerPass
    expect(asked).toMatchObject({ kind: 'read', asked: 3 })

    // The backlink pass is due a week after its last, but the AI answer pass just ran.
    vi.setSystemTime(Date.now() + 7 * DAY_MS - 6 * 3_600_000)
    await t.run(async (ctx) =>
      ctx.db.patch(workspaceId, { aiAnswerPass: { kind: 'read', at: Date.now() - 60_000, asked: 3, shown: 2, named: 1 } })
    )
    await t.mutation(internal.internal.backlinks.weekly, {})
    expect((await t.run(async (ctx) => ctx.db.get(workspaceId)))?.backlinkPass).toMatchObject({ kind: 'read', at: backlinkPassAt })

    await t.mutation(internal.internal.aiAnswers.weekly, {})
    const answers = await t.run(async (ctx) => ctx.db.query('aiAnswers').collect())
    expect(answers).toHaveLength(3)
  })
})

describe('what the cited pages become (ADR 0015, decision 6)', () => {
  it('has the next backlink pass read the pages an AI Overview cites first, never a cited Reddit thread', async () => {
    const t = setup()
    await withQuestions(t)
    await t.mutation(api.private.aiAnswers.ask, {})
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
    await t.mutation(api.private.backlinks.find, {})
    await t.finishAllScheduledFunctions(() => {})
    const { backlinks } = await t.query(api.private.backlinks.list, { now: Date.now() })
    // The page cited for a question naming a competitor is a round-up, so it comes first of the two.
    expect(backlinks.slice(0, 2).map((backlink) => [backlink.host, backlink.google])).toEqual([
      ['tools-2.example', { position: 1, query: QUESTIONS[1], aiOverview: true }],
      ['tools-1.example', { position: 1, query: QUESTIONS[0], aiOverview: true }],
    ])
    // Titled by the page itself, not by its label in the AI Overview.
    expect(backlinks[0]?.title).toBe('The best tools for small teams')
    expect(backlinks.some((backlink) => backlink.host.endsWith('reddit.com'))).toBe(false)
    expect(backlinks.some((backlink) => backlink.google.aiOverview !== true)).toBe(true)
  })
})

/** An AI answer to the first question that cites these pages, in this order. */
async function answerCiting(t: Test, workspaceId: Id<'workspaces'>, urls: string[]): Promise<Id<'aiAnswers'>> {
  return t.run(async (ctx) =>
    ctx.db.insert('aiAnswers', {
      workspaceId,
      question: QUESTIONS[0] ?? '',
      overview: {
        kind: 'shown',
        text: 'Tally is a good pick.',
        namesSponsor: false,
        competitorsNamed: ['Tally'],
        citations: [
          ...urls.map((url) => ({ title: 'As Google cites it', link: { kind: 'resolved' as const, url } })),
          { title: 'Best tools', link: { kind: 'unresolved', why: 'Google answered 429' } },
        ],
      },
      readAt: Date.now(),
      mock: true,
    })
  )
}

/** Where each page the first question's newest AI answer cites stands, as the page shows it. */
async function standings(t: Test) {
  const view = await t.query(api.private.aiAnswers.list, { now: Date.now() })
  const overview = view.questions[0]?.answers[0]?.overview
  if (overview?.kind !== 'shown') throw new Error('shows no AI Overview')
  return overview.citations.map((citation) => citation.standing)
}

describe('a cited page the operator adds to the backlinks (ADR 0024, decision 1)', () => {
  it('reads the page, keeps it as a new backlink with how to reach its site, and shows its whole site as added', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const answerId = await answerCiting(t, workspaceId, ['https://lists.example/best', 'https://blog.lists.example/more'])
    expect(await standings(t)).toEqual([{ kind: 'open' }, { kind: 'open' }, { kind: 'refused', why: 'Address not found' }])

    const added = await t.action(api.private.aiAnswers.addToBacklinks, { answerId, url: 'https://lists.example/best' })
    expect(added).toEqual({ host: 'lists.example', kind: 'read' })
    const { backlinks } = await t.query(api.private.backlinks.list, { now: Date.now() })
    expect(backlinks).toHaveLength(1)
    expect(backlinks[0]).toMatchObject({
      url: 'https://lists.example/best',
      title: 'The best tools for small teams',
      status: { kind: 'new' },
      google: { position: 1, query: QUESTIONS[0], aiOverview: true },
    })
    expect(backlinks[0]?.contacts).toContainEqual({
      kind: 'email',
      address: 'editor@lists.example',
      foundOn: 'https://lists.example/contact',
    })
    const inBacklinks = { kind: 'backlink', backlinkId: backlinks[0]?._id, status: 'new' }
    expect((await standings(t)).slice(0, 2)).toEqual([inBacklinks, inBacklinks])
    await expect(t.action(api.private.aiAnswers.addToBacklinks, { answerId, url: 'https://blog.lists.example/more' })).rejects.toThrow(
      'This site is in your backlinks already'
    )
  })

  it('says why a page cannot be added: the operator’s own places, social and video sites, a prospect’s, and a closed site', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    await t.run(async (ctx) => ctx.db.patch(workspaceId, { closedDomains: ['closed.example'] }))
    const answerId = await answerCiting(t, workspaceId, [
      'https://formstep.io/blog/intake',
      'https://community.n8n.io/t/forms/1',
      'https://www.reddit.com/r/Accounting/comments/abc/forms/',
      'https://www.linkedin.com/posts/ada',
      'https://www.youtube.com/watch?v=1',
      'https://www.closed.example/best',
    ])
    expect(await standings(t)).toEqual([
      { kind: 'refused', why: 'Your own site' },
      { kind: 'refused', why: 'A forum you take part on' },
      { kind: 'refused', why: 'Reddit thread' },
      { kind: 'refused', why: 'Social post' },
      { kind: 'refused', why: 'Video' },
      { kind: 'refused', why: 'Takes no submissions' },
      { kind: 'refused', why: 'Address not found' },
    ])
    await expect(t.action(api.private.aiAnswers.addToBacklinks, { answerId, url: 'https://www.youtube.com/watch?v=1' })).rejects.toThrow(
      'This page cannot be a backlink: Video.'
    )
    await expect(t.action(api.private.aiAnswers.addToBacklinks, { answerId, url: 'https://elsewhere.example/' })).rejects.toThrow(
      'This AI answer no longer cites that page.'
    )
  })

  it('keeps a page it cannot read as such, for the operator to write to themselves', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const answerId = await answerCiting(t, workspaceId, ['https://blocks.example/gone'])
    const added = await t.action(api.private.aiAnswers.addToBacklinks, { answerId, url: 'https://blocks.example/gone' })
    expect(added).toEqual({ host: 'blocks.example', kind: 'unread', why: 'it answered 404' })
    const { backlinks } = await t.query(api.private.backlinks.list, { now: Date.now() })
    expect(backlinks[0]).toMatchObject({ kind: 'other', fit: null, title: 'As Google cites it', contacts: [] })
    expect(backlinks[0]?.why).toContain('Stepradar could not read this page (it answered 404)')
    const backlinkId = backlinks[0]?._id
    if (backlinkId === undefined) throw new Error('added no backlink')
    await expect(t.action(api.private.backlinks.draftMessage, { backlinkId, purpose: 'first' })).rejects.toThrow(
      'write to the site yourself, or let it go'
    )
  })

  it('drafts a message to the site of a long shot as to any other', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const url = 'https://rival.example/blog/intake'
    const answerId = await answerCiting(t, workspaceId, [url])
    await t.action(api.private.aiAnswers.addToBacklinks, { answerId, url })
    const added = await t.run(async (ctx) => ctx.db.query('backlinks').first())
    if (added === null) throw new Error('added no backlink')
    // The mock reads every page as a good fit: what the session says of a rival's page with no place for a listing.
    await t.run(async (ctx) => ctx.db.patch(added._id, { kind: 'other', where: '', warning: 'Rival sells the same job.' }))
    await t.action(api.private.backlinks.draftMessage, { backlinkId: added._id, purpose: 'first' })
    const drafted = await t.run(async (ctx) => ctx.db.get(added._id))
    expect(drafted?.message?.text).toContain('formstep.io')
  })

  it('makes one let go before anyone was written to new again, and refuses one written to within the year', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    const url = 'https://lists.example/best'
    const answerId = await answerCiting(t, workspaceId, [url])
    await t.action(api.private.aiAnswers.addToBacklinks, { answerId, url })
    const only = async () => {
      const { backlinks } = await t.query(api.private.backlinks.list, { now: Date.now() })
      const [backlink] = backlinks
      if (backlink === undefined || backlinks.length !== 1) throw new Error(`${backlinks.length} backlinks, not one`)
      return backlink
    }
    const { _id: backlinkId } = await only()
    await t.run(async (ctx) => ctx.db.patch(backlinkId, { warning: 'Lists sells a rival.', followedUpAt: 1 }))
    await t.mutation(api.private.backlinks.letGo, { backlinkId })
    expect((await standings(t))[0]).toEqual({ kind: 'open' })

    await t.action(api.private.aiAnswers.addToBacklinks, { answerId, url })
    const again = await only()
    expect(again).toMatchObject({ _id: backlinkId, status: { kind: 'new' } })
    expect(again.warning).toBeUndefined()
    expect(again.followedUpAt).toBeUndefined()

    await t.mutation(api.private.backlinks.contacted, { backlinkId, way: 'email' })
    await t.mutation(api.private.backlinks.letGo, { backlinkId })
    expect((await standings(t))[0]).toEqual({ kind: 'backlink', backlinkId, status: 'let_go' })
  })

  it('keeps no second page of a site the operator added while a pass was reading', async () => {
    const t = setup()
    const workspaceId = await withQuestions(t)
    await t.mutation(api.private.backlinks.setSearches, { searches: ['best intake forms tools'] })
    // The pass's mock results are on tools-1-1.example and two more sites.
    const url = 'https://tools-1-1.example/another'
    const answerId = await answerCiting(t, workspaceId, [url])
    await t.mutation(api.private.backlinks.find, {})
    await t.action(api.private.aiAnswers.addToBacklinks, { answerId, url })
    await t.finishAllScheduledFunctions(() => {})
    const { backlinks } = await t.query(api.private.backlinks.list, { now: Date.now() })
    expect(backlinks.filter((backlink) => backlink.domain === 'tools-1-1.example').map((backlink) => backlink.url)).toEqual([url])
    expect(backlinks.length).toBeGreaterThan(1)
  })
})
