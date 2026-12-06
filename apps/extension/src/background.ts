import { backend, type Connection } from './backend'
import { messageOf } from './errors'
import { readLinkedInSearch, readXSearch } from './feed-page'
import { searchGoogle, type GoogleTab } from './google'
import { readAiOverview } from './ai-overview-page'
import { readAiOverviews } from './google-ai'
import { askGoto, readGooglePage, rejectConsent } from './google-page'
import type { GotoHeard } from './goto'
import { findComment, postComment, readRedditPage } from './page'
import { heldPosts, loadSettings, noteOutcome } from './settings'
import { postApproved, tellHeld, type Posting } from './reply-post'
import { linkedinSearchUrl, xSearchUrl, type AnswerBody, type RequestAsk } from '@stepradar/shared'
import { readComments, readSubreddit, readThreads, searchFeed, searchReddit, type FeedSite, type ReadPage, type Tab } from './sweep'

/**
 * The extension's worker (ADR 0009, decision 4). Every minute it asks
 * Stepradar for work and does it: each request reads a subreddit, or
 * Reddit's search, on old.reddit, or X's or LinkedIn's search (ADR 0013),
 * or the threads that rank on Google (ADR 0018), in a tab of a minimized
 * window of its own, a few seconds between pages,
 * and answers with what it read or says why it could not. A backlink pass's
 * search of Google, and an AI answer pass's read of its AI Overview, run in a
 * minimized incognito window instead, opened for that request alone and
 * closed once it is answered (ADR 0014, ADR 0015). It posts only a
 * Reddit reply the operator approved with Submit in the studio, and never
 * votes, likes, follows or joins anything.
 */

/** A request that reads, every kind but a post (reply-post.ts). */
type ReadAsk = Exclude<RequestAsk, { kind: 'post_reply' }>

const ALARM = 'claim'
/** How long between two pages, at least, and how much longer at most. */
const PAUSE_MS = 3_000
const PAUSE_JITTER_MS = 2_000
/** How long between two looks for a comment just posted. */
const FIND_PAUSE_MS = 1_000
/** How long a page may take to load before it counts as unreadable. */
const LOAD_TIMEOUT_MS = 30_000
/** How long between two of Google's links followed, at least, and how much longer at most: a person's clicks, not a page's read. */
const LINK_PAUSE_MS = 1_000
const LINK_PAUSE_JITTER_MS = 1_000
/** How long the worker waits to hear a `/goto` link's redirect after the page's fetch of it returned. */
const REDIRECT_WAIT_MS = 2_000
/** Why a Google search cannot run while Chrome keeps the extension out of incognito windows (ADR 0014, decision 2). */
const INCOGNITO_NOT_ALLOWED = 'Allow Stepradar in Incognito in chrome://extensions'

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
  const connection = await savedConnection()
  // The options page says the extension is not connected while it has no token: nothing to ask then.
  if (connection === null) return
  const stepradar = backend(connection)
  const reader = readingWindow()
  try {
    const posting: Posting = {
      held: heldPosts,
      backend: stepradar,
      tab: reader,
      pause: () => wait(FIND_PAUSE_MS),
      now: Date.now,
      note: noteOutcome,
    }
    await tellHeld(posting)
    for (let request = await stepradar.claim(); request !== null; request = await stepradar.claim()) {
      // A post is never failed once it may have gone out (reply-post.ts).
      if (request.ask.kind === 'post_reply') {
        await postApproved(request.id, request.ask, posting)
        continue
      }
      try {
        await stepradar.answer(request.id, await doRequest(request.ask, reader))
      } catch (error) {
        const why = messageOf(error)
        await stepradar.fail(request.id, why)
        await noteOutcome(`Could not read ${whereAsked(request.ask)}: ${why}`)
      }
    }
  } catch (error) {
    await noteOutcome(`Could not reach Stepradar: ${messageOf(error)}`)
  } finally {
    await reader.close()
  }
}

/** Where Stepradar answers and its token, or null without them; a read Chrome refuses is said on the options page. */
async function savedConnection(): Promise<Connection | null> {
  try {
    return (await loadSettings()).connection
  } catch (error) {
    await noteOutcome(`Could not read the extension’s settings: ${messageOf(error)}`)
    return null
  }
}

/** What a request to read asks, done in the extension's tab, with a line for the options page. */
async function doRequest(ask: ReadAsk, tab: Tab): Promise<AnswerBody> {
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
    case 'search_google': {
      const answer = await withGoogleTab((google) => searchGoogle(ask, google, { page: pause, link: linkPause }))
      const found = answer.searches.flatMap((search) => search.results)
      const resolved = found.filter((result) => result.link.kind === 'resolved').length
      const what = ask.for === 'prospects' ? 'prospect' : 'backlink'
      await noteOutcome(`Searched Google for ${ask.queries.length} ${what} searches: ${found.length} results, ${resolved} links followed.`)
      return answer
    }
    case 'read_ai_overview': {
      const answer = await withGoogleTab((google) => readAiOverviews(ask, google, { page: pause, link: linkPause, wait }))
      const shown = answer.questions.filter((question) => question.overview !== null).length
      await noteOutcome(`Read Google’s AI Overview for ${ask.questions.length} AI questions: ${shown} showed one.`)
      return answer
    }
    case 'read_threads': {
      const answer = await readThreads(ask, read, pause)
      const open = answer.posts.filter((post) => !post.closed).length
      await noteOutcome(`Read ${answer.posts.length} threads that rank on Google: ${open} still take replies.`)
      return answer
    }
    case 'read_comments': {
      const answer = await readComments(ask, read, pause)
      await noteOutcome(`Read the replies under your comments in r/${ask.subreddit}: ${answer.replies.length}.`)
      return answer
    }
  }
}

/** Where a request reads, as the options page says it. */
function whereAsked(ask: ReadAsk): string {
  switch (ask.kind) {
    case 'search_reddit':
      return 'in Reddit’s search'
    case 'search_x':
      return 'in X’s search'
    case 'search_linkedin':
      return 'in LinkedIn’s search'
    case 'search_google':
      return 'in Google’s results'
    case 'read_ai_overview':
      return 'Google’s AI Overview'
    case 'read_threads':
      return 'the threads that rank on Google'
    default:
      return `in r/${ask.subreddit}`
  }
}

function pause(): Promise<void> {
  return wait(PAUSE_MS + Math.random() * PAUSE_JITTER_MS)
}

function linkPause(): Promise<void> {
  return wait(LINK_PAUSE_MS + Math.random() * LINK_PAUSE_JITTER_MS)
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * One minimized window with one tab, opened on the first page asked for and
 * closed with `close`; incognito when asked, which then carries none of the
 * operator's sign-ins or cookies.
 */
function windowTab(incognito: boolean) {
  let tabId: number | null = null
  let windowId: number | null = null
  const navigate = async (url: string): Promise<number> => {
    if (tabId !== null) {
      await chrome.tabs.update(tabId, { url })
      return tabId
    }
    const opened = await chrome.windows.create({ url, focused: false, state: 'minimized', incognito })
    windowId = opened?.id ?? null
    tabId = opened?.tabs?.[0]?.id ?? null
    if (tabId === null) throw new Error('Chrome opened no tab to read in.')
    return tabId
  }
  /** The tab, once a page is open in it. */
  const openTab = (): number => {
    if (tabId === null) throw new Error('No page is open to run in.')
    return tabId
  }
  /** Runs one of the page readers' self-contained functions in the tab. */
  const run = async <A extends unknown[], R>(func: (...args: A) => R, ...args: A): Promise<Awaited<R>> => {
    const [result] = await chrome.scripting.executeScript({ target: { tabId: openTab() }, func, args })
    if (result?.result === undefined) throw new Error('Nothing could be read on the page.')
    return result.result as Awaited<R>
  }
  return {
    open: async (url: string) => {
      await loaded(() => navigate(url))
    },
    /** Runs `func` in the tab and waits for the page it leads to. */
    runThenLoad: async <A extends unknown[], R>(func: (...args: A) => R, ...args: A): Promise<void> => {
      await loaded(async () => {
        await run(func, ...args)
        return openTab()
      })
    },
    run,
    tabId: openTab,
    close: async () => {
      if (windowId !== null) await chrome.windows.remove(windowId).catch(() => {})
    },
  }
}

/** One minimized window with one tab, opened on the first page a run opens and closed when the run ends. */
function readingWindow(): Tab & { close: () => Promise<void> } {
  const { open, run, close } = windowTab(false)
  return {
    open,
    close,
    read: () => run(readRedditPage),
    readX: () => run(readXSearch, RESULTS_WAIT_MS),
    readLinkedIn: () => run(readLinkedInSearch, RESULTS_WAIT_MS),
    post: (text) => run(postComment, text),
    find: (user, before) => run(findComment, user, before),
  }
}

/**
 * Runs a Google search in a minimized incognito window of its own, closed
 * once it is done (ADR 0014, decision 2). Chrome keeps the extension out of
 * incognito windows until the operator allows it there, and the search then
 * fails rather than run in a normal window, which is signed in to Google.
 */
async function withGoogleTab<R>(search: (tab: GoogleTab) => Promise<R>): Promise<R> {
  if (!(await chrome.extension.isAllowedIncognitoAccess())) throw new Error(INCOGNITO_NOT_ALLOWED)
  const tab = windowTab(true)
  const answers = gotoAnswers()
  // The results page open, for what goto.ts says of a link Google did not redirect: when it opened, and how many links were asked of it.
  let page = { openedAt: Date.now(), asked: 0 }
  try {
    return await search({
      open: async (url) => {
        await tab.open(url)
        page = { openedAt: Date.now(), asked: 0 }
      },
      read: () => tab.run(readGooglePage),
      readOverview: () => tab.run(readAiOverview),
      rejectConsent: async () => {
        if (!(await tab.run(rejectConsent, false))) return false
        await tab.runThenLoad(rejectConsent, true)
        return true
      },
      resolve: async (href) => {
        page.asked += 1
        const asked = { nth: page.asked, afterMs: Date.now() - page.openedAt }
        const seen = await tab.run(askGoto, href)
        return { heard: await answers.heardFor(href, tab.tabId()), seen, asked }
      },
    })
  } finally {
    answers.stop()
    await tab.close()
  }
}

/**
 * Google's answers to its `/goto` links, heard as the incognito tab's page
 * asks for each (`askGoto`): the page cannot read a redirect, but the worker
 * sees its `Location` (ADR 0014, amendment of 2026-12-05). The redirect
 * itself is never followed. What an answer says is goto.ts's to read.
 */
function gotoAnswers() {
  const heard = new Map<string, GotoHeard>()
  const key = (tabId: number, url: string) => `${tabId} ${url}`
  const listener = (details: chrome.webRequest.OnHeadersReceivedDetails): undefined => {
    const location = details.responseHeaders?.find((header) => header.name.toLowerCase() === 'location')?.value
    heard.set(key(details.tabId, details.url), {
      status: details.statusCode,
      location: location === undefined ? null : new URL(location, details.url).href,
    })
  }
  chrome.webRequest.onHeadersReceived.addListener(listener, { urls: ['https://www.google.com/goto*'] }, ['responseHeaders'])
  return {
    /** The answer to a link the page has asked for, waited for up to REDIRECT_WAIT_MS; null when none was heard by then. */
    heardFor: async (href: string, tabId: number): Promise<GotoHeard | null> => {
      for (let waited = 0; waited <= REDIRECT_WAIT_MS; waited += 100) {
        const response = heard.get(key(tabId, href))
        if (response !== undefined) return response
        await wait(100)
      }
      return null
    },
    stop: () => chrome.webRequest.onHeadersReceived.removeListener(listener),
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
