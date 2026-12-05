import { describe, expect, it } from 'vitest'
import { BackendRefusal } from '../src/backend'
import type { CommentSeen, PostStart } from '../src/page'
import { postApproved, tellHeld, type HeldPosts, type PostedAnswer, type Posting } from '../src/reply-post'

const ASK = { replyId: 'reply1', threadUrl: 'https://www.reddit.com/r/n8n/comments/a/a_post/', subreddit: 'n8n', text: 'Try a form step.' }
const THREAD = 'https://old.reddit.com/r/n8n/comments/a/a_post/'
const COMMENT = { permalink: 'https://old.reddit.com/r/n8n/comments/a/a_post/c1/', externalId: 't1_c1', text: 'Try a form step.' }

/**
 * A worker posting into a thread that answers the post with `start`, then
 * shows `seen` one after another, with a backend that answers as `answers`
 * says, one call after another (heard when none is left), and a store that
 * outlives it, as Chrome's does the worker.
 */
function worker(options: { start?: PostStart | Error; seen?: CommentSeen[]; answers?: Error[]; store?: { posts: HeldPosts } }) {
  const store = options.store ?? { posts: {} }
  const answers = options.answers ?? []
  const seen = options.seen ?? []
  const calls = {
    opened: [] as string[],
    posted: 0,
    answered: [] as [string, PostedAnswer][],
    failed: [] as [string, string][],
    notes: [] as string[],
  }
  let now = 1_000
  const posting: Posting = {
    held: {
      load: async () => structuredClone(store.posts),
      save: async (posts) => {
        store.posts = structuredClone(posts)
      },
    },
    backend: {
      answer: async (requestId, answer) => {
        calls.answered.push([requestId, answer])
        const refusal = answers.shift()
        if (refusal !== undefined) throw refusal
      },
      fail: async (requestId, why) => {
        calls.failed.push([requestId, why])
      },
    },
    tab: {
      open: async (url) => {
        calls.opened.push(url)
      },
      post: async () => {
        calls.posted++
        const start = options.start ?? { kind: 'submitted', user: 'me', before: [] }
        if (start instanceof Error) throw start
        return start
      },
      find: async () => seen.shift() ?? { kind: 'waiting' },
      read: async () => ({ kind: 'unreadable', title: '' }),
      readX: async () => ({ kind: 'unreadable', title: '' }),
      readLinkedIn: async () => ({ kind: 'unreadable', title: '' }),
    },
    pause: async () => {},
    now: () => now,
    note: async (outcome) => {
      calls.notes.push(outcome)
    },
  }
  return { posting, calls, store, later: (ms: number) => (now += ms) }
}

describe('postApproved', () => {
  it('posts on old.reddit, answers with the comment once Reddit shows it, and keeps nothing', async () => {
    const { posting, calls, store } = worker({ seen: [{ kind: 'waiting' }, { kind: 'found', comment: COMMENT }] })
    await postApproved('req1', ASK, posting)
    expect(calls.opened).toEqual([THREAD])
    expect(calls.answered).toEqual([['req1', { ...COMMENT, already: false }]])
    expect(calls.failed).toEqual([])
    expect(store.posts).toEqual({})
  })

  it('answers with the comment already there instead of posting twice', async () => {
    const { posting, calls } = worker({ start: { kind: 'already', comment: COMMENT } })
    await postApproved('req1', ASK, posting)
    expect(calls.answered).toEqual([['req1', { ...COMMENT, already: true }]])
  })

  it('fails with why when nothing reached Reddit, or with Reddit’s own words, keeping that submit to look for first', async () => {
    const signedOut = worker({ start: { kind: 'signed-out' } })
    await postApproved('req1', ASK, signedOut.posting)
    expect(signedOut.calls.failed).toEqual([['req1', expect.stringMatching(/Sign in to Reddit/)]])
    const closed = worker({ start: { kind: 'closed' } })
    await postApproved('req1', ASK, closed.posting)
    expect(closed.calls.failed).toEqual([['req1', expect.stringMatching(/takes no more comments/)]])
    const limited = worker({ seen: [{ kind: 'error', message: 'you are doing that too much.' }] })
    await postApproved('req1', ASK, limited.posting)
    expect(limited.calls.failed).toEqual([['req1', 'Reddit said: you are doing that too much.']])
    expect([signedOut, closed].map(({ store }) => store.posts)).toEqual([{}, {}])
    expect(limited.store.posts.reply1).toMatchObject({ kind: 'submitted', requestId: 'req1', submitter: { user: 'me', before: [] } })
  })

  it('never fails a post the backend did not hear, and tells it again after a pause until it does, across restarts', async () => {
    const first = worker({ seen: [{ kind: 'found', comment: COMMENT }], answers: [new TypeError('Failed to fetch')] })
    await postApproved('req1', ASK, first.posting)
    expect(first.calls.failed).toEqual([])
    expect(first.calls.notes.at(-1)).toMatch(/could not tell Stepradar \(Failed to fetch\)/)
    expect(first.store.posts.reply1).toMatchObject({ kind: 'shown', requestId: 'req1', tries: 1, nextAt: 31_000 })

    // The worker restarted: a run before the pause is over leaves it, a later one tells it.
    const restarted = worker({ store: first.store })
    await tellHeld(restarted.posting)
    expect(restarted.calls.answered).toEqual([])
    restarted.later(30_000)
    await tellHeld(restarted.posting)
    expect(restarted.calls.answered).toEqual([['req1', { ...COMMENT, already: false }]])
    expect(restarted.store.posts).toEqual({})
  })

  it('answers the same request handed out again from what it kept, without posting', async () => {
    const first = worker({ seen: [{ kind: 'found', comment: COMMENT }], answers: [new BackendRefusal(500, 'Server Error')] })
    await postApproved('req1', ASK, first.posting)
    const again = worker({ store: first.store })
    await postApproved('req1', ASK, again.posting)
    expect(again.calls.posted).toBe(0)
    expect(again.calls.answered).toEqual([['req1', { ...COMMENT, already: false }]])
    expect(again.store.posts).toEqual({})
  })

  it('forgets a post the backend heard before, and keeps one it no longer waits for to answer the next Submit', async () => {
    const heard = worker({
      seen: [{ kind: 'found', comment: COMMENT }],
      answers: [new BackendRefusal(409, 'This request was answered already.')],
    })
    await postApproved('req1', ASK, heard.posting)
    expect(heard.store.posts).toEqual({})

    const closed = worker({
      seen: [{ kind: 'found', comment: COMMENT }],
      answers: [new BackendRefusal(409, 'This request was failed already.')],
    })
    await postApproved('req1', ASK, closed.posting)
    expect(closed.store.posts.reply1).toMatchObject({ kind: 'shown', requestId: null })
    await tellHeld(closed.posting)
    expect(closed.calls.answered).toHaveLength(1)
    const submitAgain = worker({ store: closed.store })
    await postApproved('req2', ASK, submitAgain.posting)
    expect(submitAgain.calls.posted).toBe(0)
    expect(submitAgain.calls.answered).toEqual([['req2', { ...COMMENT, already: false }]])
  })

  it('leaves a submit Reddit does not show claimed, and looks for it before it posts again for that request', async () => {
    const first = worker({})
    await postApproved('req1', ASK, first.posting)
    expect(first.calls.failed).toEqual([])
    expect(first.calls.answered).toEqual([])
    expect(first.store.posts.reply1).toMatchObject({ kind: 'submitted', requestId: 'req1', submitter: { user: 'me', before: [] } })

    const stillUnseen = worker({ store: first.store })
    await postApproved('req1', ASK, stillUnseen.posting)
    expect(stillUnseen.calls.posted).toBe(0)
    expect(stillUnseen.calls.failed).toEqual([])

    const shownNow = worker({ store: first.store, seen: [{ kind: 'found', comment: COMMENT }] })
    await postApproved('req1', ASK, shownNow.posting)
    expect(shownNow.calls.posted).toBe(0)
    expect(shownNow.calls.answered).toEqual([['req1', { ...COMMENT, already: false }]])
  })

  it('keeps a submit whose outcome was lost, and posts again only for a new Submit', async () => {
    const lost = worker({ start: new Error('Frame was removed') })
    await postApproved('req1', ASK, lost.posting)
    expect(lost.calls.failed).toEqual([])
    expect(lost.store.posts.reply1).toMatchObject({ kind: 'submitted', requestId: 'req1', submitter: null })

    const handedOutAgain = worker({ store: lost.store })
    await postApproved('req1', ASK, handedOutAgain.posting)
    expect(handedOutAgain.calls.posted).toBe(0)

    const submitAgain = worker({ store: lost.store, start: { kind: 'already', comment: COMMENT } })
    await postApproved('req2', ASK, submitAgain.posting)
    expect(submitAgain.calls.posted).toBe(1)
    expect(submitAgain.calls.answered).toEqual([['req2', { ...COMMENT, already: true }]])
  })
})
