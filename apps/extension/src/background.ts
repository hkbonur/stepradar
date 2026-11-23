import { backend } from './backend'
import { readRedditPage, type RedditPage } from './page'
import { loadSettings, noteOutcome } from './settings'
import type { AnswerBody, RequestAsk } from '@stepradar/shared'
import { readSubreddit, readThread, type ReadPage } from './sweep'

/**
 * The extension's worker (ADR 0009, decision 4). Every minute it asks
 * Stepradar for work and does it: each request reads a subreddit on
 * old.reddit in a tab of a minimized window of its own, a few seconds
 * between pages, and answers with what it read or says why it could not.
 * It never posts, votes or joins anything.
 */

const ALARM = 'claim'
/** How long between two pages, at least, and how much longer at most. */
const PAUSE_MS = 3_000
const PAUSE_JITTER_MS = 2_000
/** How long a page may take to load before it counts as unreadable. */
const LOAD_TIMEOUT_MS = 30_000

chrome.runtime.onInstalled.addListener(() => void chrome.alarms.create(ALARM, { periodInMinutes: 1 }))
chrome.runtime.onStartup.addListener(() => void chrome.alarms.create(ALARM, { periodInMinutes: 1 }))
chrome.action.onClicked.addListener(() => void chrome.runtime.openOptionsPage())
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) void work()
})

let working = false

/** Does every request waiting, one after another, unless a run is already at it. */
async function work(): Promise<void> {
  if (working) return
  const { connection } = await loadSettings()
  if (connection === null) return
  working = true
  const stepradar = backend(connection)
  const reader = readingWindow()
  try {
    for (let request = await stepradar.claim(); request !== null; request = await stepradar.claim()) {
      try {
        await stepradar.answer(request.id, await doRequest(request.ask, reader.read))
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        await stepradar.fail(request.id, why)
        await noteOutcome(`Could not read r/${request.ask.subreddit}: ${why}`)
      }
    }
  } catch (error) {
    await noteOutcome(`Could not reach Stepradar: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    await reader.close()
    working = false
  }
}

/** What a request asks, read, with a line for the options page. */
async function doRequest(ask: RequestAsk, read: ReadPage): Promise<AnswerBody> {
  if (ask.kind === 'read_subreddit') {
    const answer = await readSubreddit(ask, read, pause)
    await noteOutcome(`Read r/${ask.subreddit}: ${answer.posts.length} new posts.`)
    return answer
  }
  const answer = await readThread(ask, read, pause)
  await noteOutcome(answer.post === null ? `A thread in r/${ask.subreddit} is gone.` : `Read a thread in r/${ask.subreddit} whole.`)
  return answer
}

function pause(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, PAUSE_MS + Math.random() * PAUSE_JITTER_MS))
}

/** One minimized window with one tab, opened on the first page a run reads and closed when the run ends. */
function readingWindow() {
  let tabId: number | null = null
  let windowId: number | null = null
  const open = async (url: string): Promise<number> => {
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
  return {
    read: async (url: string): Promise<RedditPage> => {
      const tab = await loaded(() => open(url))
      const [result] = await chrome.scripting.executeScript({ target: { tabId: tab }, func: readRedditPage })
      if (result?.result === undefined) throw new Error(`Nothing could be read on ${url}.`)
      return result.result as RedditPage
    },
    close: async (): Promise<void> => {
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
    const timer = setTimeout(() => finish(() => reject(new Error('Reddit took too long to load.'))), LOAD_TIMEOUT_MS)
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
