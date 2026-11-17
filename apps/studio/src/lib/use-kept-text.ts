import React from 'react'

/** How long an edit the operator never sent is kept in the browser. */
const KEPT_MS = 7 * 24 * 3_600_000

type Kept = { text: string; keptAt: number }

function read(key: string): string | null {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const kept: unknown = JSON.parse(raw)
    if (typeof kept !== 'object' || kept === null || !('text' in kept) || !('keptAt' in kept)) return null
    const { text, keptAt } = kept
    if (typeof text !== 'string' || typeof keptAt !== 'number' || Date.now() - keptAt > KEPT_MS) {
      localStorage.removeItem(key)
      return null
    }
    return text
  } catch {
    // Storage blocked (private mode): nothing was kept.
    return null
  }
}

function write(key: string, text: string | null) {
  try {
    if (text === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify({ text, keptAt: Date.now() } satisfies Kept))
  } catch {
    // Storage blocked or full: the edit lives in the page only, as before.
  }
}

/**
 * Text the operator is editing, kept in this browser until it is sent, so a
 * rewrite survives the phone reloading the studio while they were in the
 * forum's app. What equals the starting text is not kept. `forget` drops it
 * once the edit went out or was passed on.
 */
export function useKeptText(key: string, initial: string): [string, (text: string) => void, () => void] {
  const [text, setText] = React.useState(() => read(key) ?? initial)
  return [
    text,
    (next) => {
      setText(next)
      write(key, next === initial ? null : next)
    },
    () => write(key, null),
  ]
}
