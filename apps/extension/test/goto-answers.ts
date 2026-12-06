import type { GotoAnswer } from '../src/goto'

/** The seventh link asked of a results page, 11 s after it opened: where Google's answers were pages on 2026-12-06. */
const asked = { nth: 7, afterMs: 11_400 }

/** Google's answer to a `/goto` link as a redirect to `url`, heard by the worker. */
export function redirectTo(url: string): GotoAnswer {
  return { heard: { status: 302, location: url }, seen: { kind: 'redirect' }, asked }
}

/** A redirect the worker heard nothing of in time. */
export const UNHEARD: GotoAnswer = { heard: null, seen: { kind: 'redirect' }, asked }

export const UNHEARD_WHY = 'Google redirected its link, and the extension heard no answer to it in time.'

/** Google's answer as a page instead of a redirect, which the results page read. */
export function pageSaying(text: string, shown = true): GotoAnswer {
  return {
    heard: { status: 200, location: null },
    seen: { kind: 'page', status: 200, contentType: 'text/html; charset=UTF-8', length: text.length, text, shown },
    asked,
  }
}
