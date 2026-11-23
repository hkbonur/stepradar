/**
 * The studio key (ADR 0009, decision 5): a secret this studio keeps in its
 * browser storage and sends with Submit, so a page on another site, which can
 * reach the local backend too, cannot post from the operator's account. The
 * first studio to open claims it; another browser holds none.
 */

const STORAGE_KEY = 'stepradar:studio-key'

/** Where this studio stands: holding the key, or not, because another browser claimed it first. */
export type StudioKey = { kind: 'held'; key: string } | { kind: 'elsewhere' }

let claiming: Promise<StudioKey> | null = null

/** The key this studio holds, claiming one on the first call; every caller shares the one claim. */
export function studioKey(claim: (args: { key: string }) => Promise<unknown>): Promise<StudioKey> {
  claiming ??= claimOnce(claim)
  return claiming
}

async function claimOnce(claim: (args: { key: string }) => Promise<unknown>): Promise<StudioKey> {
  const held = readKey()
  if (held !== null) return { kind: 'held', key: held }
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const key = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, '')
  try {
    await claim({ key })
  } catch {
    // The backend has a key already: another browser claimed it (core/posting.ts `claimStudioKey`).
    return { kind: 'elsewhere' }
  }
  localStorage.setItem(STORAGE_KEY, key)
  return { kind: 'held', key }
}

function readKey(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}
