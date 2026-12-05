import type { Connection } from './backend'
import type { HeldPosts } from './reply-post'

/** What the extension keeps in Chrome: where Stepradar answers, its token, and how the last sweep went, for the options page. */
export interface Settings {
  connection: Connection | null
  last: { at: number; outcome: string } | null
}

/**
 * Where the backend's routes answer, as `pnpm stepradar` built the extension
 * for this install (its VITE_CONVEX_SITE_URL); a build by hand starts on the
 * Docker backend's (`pnpm backend:up`). The options page edits it.
 */
export const DEFAULT_URL: string = import.meta.env.VITE_STEPRADAR_SITE_URL ?? 'http://127.0.0.1:3221'

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(['connection', 'last'])
  return { connection: (stored.connection as Connection | undefined) ?? null, last: (stored.last as Settings['last'] | undefined) ?? null }
}

export async function saveConnection(connection: Connection): Promise<void> {
  await chrome.storage.local.set({ connection })
}

export async function noteOutcome(outcome: string): Promise<void> {
  await chrome.storage.local.set({ last: { at: Date.now(), outcome } })
}

/** The replies posted that the backend has not heard yet (reply-post.ts), kept across the worker's restarts. */
export const heldPosts = {
  load: async (): Promise<HeldPosts> => ((await chrome.storage.local.get('heldPosts')).heldPosts as HeldPosts | undefined) ?? {},
  save: async (posts: HeldPosts): Promise<void> => {
    await chrome.storage.local.set({ heldPosts: posts })
  },
}
