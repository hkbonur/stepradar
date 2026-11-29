import { backend } from './backend'
import { readLinkedInSearch, readXSearch } from './feed-page'
import { findComment, postComment, readRedditPage } from './page'
import { loadSettings, noteOutcome } from './settings'
import { linkedinSearchUrl, xSearchUrl, type AnswerBody, type RequestAsk } from '@stepradar/shared'
import { postReply, readComments, readSubreddit, searchFeed, searchReddit, type FeedSite, type ReadPage, type Tab } from './sweep'

/**
 * The extension's worker (ADR 0009, decision 4). Every minute it asks
 * Stepradar for work and does it: each request reads a subreddit, or
 * Reddit's search, on old.reddit, or X's or LinkedIn's search (ADR 0013),
 * in a tab of a minimized window of its own, a few seconds between pages,
 * and answers with what it read or says why it could not. It posts only a
 * Reddit reply the operator approved with Submit in the studio, and never
 * votes, likes, follows or joins anything.
 */

const ALARM = 'claim'
/** How long between two pages, at least, and how much longer at most. */
const PAUSE_MS = 3_000
const PAUSE_JITTER_MS = 2_000
/** How long between two looks for a comment just posted. */
const FIND_PAUSE_MS = 1_000
/** How long a page may take to load before it counts as unreadable. */
const LOAD_TIMEOUT_MS = 30_000
/** How long X's or LinkedIn's search may take to draw its first result once loaded; a search with none waits it out. */
const RESULTS_WAIT_MS = 15_000

const X: FeedSite = { name: 'X', searchUrl: xSearchUrl }
const LINKEDIN: FeedSite = { name: 'LinkedIn', searchUrl: (q) => linkedinSearchUrl(q) }

chrome.runtime.onInstalled.addListener(() => void chrome.alarms.create(ALARM, { periodInMinutes: 1 }))
chrome.runtime.onStartup.addListener(() => void chrome.alarms.create(ALARM, { periodInMinutes: 1 }))
chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage())
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) void work()
})

let working = false

/** Does every request waiting, one after another, unless a run is already at it, even one still reading its settings. */
async function work(): Promise<void> {
  if (working) return
  working = true
  try {
    await workThrough()
  } finally {
    working = false
  }
}

async function workThrough(): Promise<void> {
  const { connection } = await loadSettings()
  if (connection === null) return
  const stepradar = backend(connection)
  const reader = readingWindow()
  try {
    for (let request = await stepradar.claim(); request !== null; request = await stepradar.claim()) {
      try {
        await stepradar.answer(request.id, await doRequest(request.ask, reader))
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        await stepradar.fail(request.id, why)
        await noteOutcome(`${request.ask.kind === 'post_reply' ? 'Could not post' : 'Could not read'} ${whereAsked(request.ask)}: ${why}`)
      }
    }
  } catch (error) {
    await noteOutcome(`Could not reach Stepradar: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await reader.close()
  }
}

/** What a request asks, done in the extension's tab, with a line for the options page. */
async function doRequest(ask: RequestAsk, tab: Tab): Promise<AnswerBody> {
  const read: ReadPage = async (url) => {
    await tab.open(url)
    return tab.read()
  }
  switch (ask.kind) {
    case 'read_subreddit': {
      const answer = await readSubreddit(ask, read, pause)
      await noteOutcome(`Read r/${ask.subreddit}: ${answer.posts.length} new posts.`)
      return answer
    }
    case 'search_reddit': {
      const answer = await searchReddit(ask, read, pause)
      await noteOutcome(`Searched Reddit for ${ask.queries.join(', ')}: ${answer.posts.length} new posts.`)
      return answer
    }
    case 'search_x':
    case 'search_linkedin': {
      const [site, readSite] = ask.kind === 'search_x' ? [X, tab.readX] : [LINKEDIN, tab.readLinkedIn]
      const readFeed = async (url: string) => {
        await tab.open(url)
        return readSite()
      }
      const answer = await searchFeed(ask, site, readFeed, pause)
      await noteOutcome(`Searched ${site.name} for ${ask.queries.join(', ')}: ${answer.posts.length} new posts.`)
      return answer
    }
    case 'read_comments': {
      const answer = await readComments(ask, read, pause)
      await noteOutcome(`Read the replies under your comments in r/${ask.subreddit}: ${answer.replies.length}.`)
      return answer
    }
    case 'post_reply': {
      const answer = await postReply(ask, tab, () => new Promise((resolve) => setTimeout(resolve, FIND_PAUSE_MS)))
      await noteOutcome(answer.already ? `Your reply in r/${ask.subreddit} was there already.` : `Posted your reply in r/${ask.subreddit}.`)
      return answer
    }
  }
}

/** Where a request reads or posts, as the options page says it. */
function whereAsked(ask: RequestAsk): string {
  switch (ask.kind) {
    case 'search_reddit':
      return 'in Reddit’s search'
    case 'search_x':
      return 'in X’s search'
    case 'search_linkedin':
      return 'in LinkedIn’s search'
    default:
      return `in r/${ask.subreddit}`
  }
}

function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, PAUSE_MS + Math.random() * PAUSE_JITTER_MS))
}

/** One minimized window with one tab, opened on the first page a run opens and closed when the run ends. */
function readingWindow(): Tab & { close: () => Promise<void> } {
  let tabId: number | null = null
  let windowId: number | null = null
  const navigate = async (url: string): Promise<number> => {
    if (tabId !== null) {
      await chrome.tabs.update(tabId, { url })
      return tabId
    }
    const opened = await chrome.windows.create({ url, focused: false, state: 'minimized' })
    windowId = opened?.id ?? null
    tabId = opened?.tabs?.[0]?.id ?? null
    if (tabId === null) throw new Error('Chrome opened no tab to read in.')
    return tabId
  }
  /** Runs one of page.ts's self-contained functions in the tab. */
  const run = async <A extends unknown[], R>(func: (...args: A) => R, ...args: A): Promise<Awaited<R>> => {
    if (tabId === null) throw new Error('No page is open to run in.')
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func, args })
    if (result?.result === undefined) throw new Error('Nothing could be read on the page.')
    return result.result as Awaited<R>
  }
  return {
    open: async (url) => {
      await loaded(() => navigate(url))
    },
    read: () => run(readRedditPage),
    readX: () => run(readXSearch, RESULTS_WAIT_MS),
    readLinkedIn: () => run(readLinkedInSearch, RESULTS_WAIT_MS),
    post: (text) => run(postComment, text),
    find: (user, before) => run(findComment, user, before),
    close: async () => {
      if (windowId !== null) await chrome.windows.remove(windowId).catch(() => {})
    },
  }
}

/**
 * Navigates, and waits until that tab finished loading or LOAD_TIMEOUT_MS
 * passed. The listener is on before the navigation starts, so a page that
 * loads at once is not missed.
 */
function loaded(navigate: () => Promise<number>): Promise<number> {
  return new Promise((resolve, reject) => {
    let target: number | null = null
    const completed = new Set<number>()
    const finish = (outcome: () => void) => {
      clearTimeout(timer)
      chrome.tabs.onUpdated.removeListener(listener)
      outcome()
    }
    const listener = (id: number, change: { status?: string }) => {
      if (change.status !== 'complete') return
      if (target === null) completed.add(id)
      else if (id === target) finish(() => resolve(id))
    }
    const timer = setTimeout(() => finish(() => reject(new Error('The page took too long to load.'))), LOAD_TIMEOUT_MS)
    chrome.tabs.onUpdated.addListener(listener)
    navigate().then(
      (id) => {
        target = id
        if (completed.has(id)) finish(() => resolve(id))
      },
      (error: unknown) => finish(() => reject(error))
    )
  })
}
