import type { Connection } from './backend'

/** What the extension keeps in Chrome: where Stepradar answers, its token, and how the last sweep went, for the options page. */
export interface Settings {
  connection: Connection | null
  last: { at: number; outcome: string } | null
}

/** The address the local backend's routes answer on (`pnpm backend:up`, VITE_CONVEX_SITE_URL). */
export const DEFAULT_URL = 'http://127.0.0.1:3221'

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
