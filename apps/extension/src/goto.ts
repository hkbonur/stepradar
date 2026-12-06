import { hostUnder, plural } from '@stepradar/shared'
import type { GotoSeen } from './google-page'

/**
 * Google's answer to a `/goto` link asked from the results page, and where
 * it sends a visitor (ADR 0014, amendments of 2026-12-05 and 2026-12-06).
 * Most answers are a redirect, whose address the worker hears. Past the
 * first few links asked of a results page Google answers with a page
 * instead: it is read for the address it sends its visitor to, and where it
 * names none it is said as it was seen, so a live pass shows what Google
 * sent.
 */

/** An answer as the worker heard it: its status, and the address its `Location` names. */
export interface GotoHeard {
  status: number
  location: string | null
}

/** One answer, as the worker and the results page each saw it (background.ts). */
export interface GotoAnswer {
  /** Null when the worker heard none in time. */
  heard: GotoHeard | null
  /** The response as the results page saw it. */
  seen: GotoSeen
  /** Which link this is of those asked since the results page opened, and how long after it opened. */
  asked: { nth: number; afterMs: number }
}

/**
 * Where an answer sends a visitor: an address outside Google, Google's check
 * for unusual traffic, with how it was met, or nowhere, with why.
 */
export type GotoRead = { kind: 'address'; url: string } | { kind: 'check'; met: string } | { kind: 'none'; why: string }

/** Google's check as a page: its form, or what it says above it. */
const CHECK_PAGE = /id\s*=\s*["']?captcha-form|unusual traffic/i

/** Where Google's answer to the `/goto` link at `href` sends a visitor. */
export function readGoto(href: string, answer: GotoAnswer): GotoRead {
  const { heard, seen, asked } = answer
  const location = heard?.location ?? null
  if (location !== null)
    return (
      led(location, 'A link redirected to it.') ?? {
        kind: 'none',
        why: `Google’s link redirected to Google again (${new URL(location).pathname}).`,
      }
    )
  if (seen.kind === 'redirect') {
    const why = heard === null ? 'the extension heard no answer to it in time' : `the extension heard ${heard.status} with no address`
    return { kind: 'none', why: `Google redirected its link, and ${why}.` }
  }
  const asPage = `A link was answered with it as a page. ${whenAsked(asked, seen.shown)}`
  if (CHECK_PAGE.test(seen.text)) return { kind: 'check', met: asPage }
  const sent = sentTo(seen.text, href)
  const read = sent === null ? null : led(sent, `A link was answered with a page that sends on to it. ${whenAsked(asked, seen.shown)}`)
  if (read !== null) return read
  const only = onlyLinkOut(seen.text)
  if (only !== null) return { kind: 'address', url: only }
  return { kind: 'none', why: `${pageSeen(seen)} ${whenAsked(asked, seen.shown)}` }
}

export function isGoogle(url: string): boolean {
  return hostUnder(new URL(url).hostname, ['google.com'])
}

/** What an address Google's answer names leads to: a page outside Google, Google's check, said as `met` says it was met, or, null, another of Google's pages. */
function led(url: string, met: string): GotoRead | null {
  if (!isGoogle(url)) return { kind: 'address', url }
  return new URL(url).pathname.startsWith('/sorry') ? { kind: 'check', met } : null
}

/** A script that navigates to an address it spells out: assigned to `location`, or handed to its `replace` or `assign` or to Google's `navigateTo`. */
const NAVIGATES = /(?:location(?:\.href)?\s*=|location\.(?:replace|assign)\(|navigateTo\([^"')]*)\s*(["'])((?:https?:|\/).*?)\1/

/**
 * The web address a page sends its visitor to, in the ways a redirect is
 * written as a page: a refresh, or a script that navigates. Null when the
 * page does neither.
 */
function sentTo(text: string, base: string): string | null {
  const refresh = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh\b[^>]*>/i.exec(text)?.[0]
  const refreshed = refresh === undefined ? undefined : /url\s*=\s*["']?\s*([^"'>\s]+)/i.exec(unescapeHtml(refresh))?.[1]
  const navigated = NAVIGATES.exec(text)?.[2]
  const written = refreshed ?? (navigated === undefined ? undefined : unescapeScript(navigated))
  if (written === undefined || !URL.canParse(written, base)) return null
  const address = new URL(written, base)
  return /^https?:$/.test(address.protocol) ? address.href : null
}

/** The one web address outside Google a page links, as a notice of a redirect links where it leads. Null with none, or more than one. */
function onlyLinkOut(text: string): string | null {
  const links = new Set(
    [...text.matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])(https?:[^"']+)\1/gi)]
      .map((link) => unescapeHtml(link[2] ?? ''))
      .filter((url) => URL.canParse(url) && !isGoogle(url))
  )
  const [only] = links
  return links.size === 1 && only !== undefined ? only : null
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' }

function unescapeHtml(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (entity: string, hex?: string, decimal?: string, name?: string) => {
    if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16))
    if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10))
    return ENTITIES[name?.toLowerCase() ?? ''] ?? entity
  })
}

/** A script's string as it reads once run: `\x3d`, `=` and `\/` as the characters they stand for. */
function unescapeScript(text: string): string {
  return text.replace(/\\(?:x([0-9a-f]{2})|u([0-9a-f]{4})|(.))/gi, (_, hex?: string, unicode?: string, other?: string) =>
    other === undefined ? String.fromCharCode(Number.parseInt(hex ?? unicode ?? '', 16)) : other
  )
}

/** A page that named no address, as it was seen: its status, type and length, its title, its first words, and what it is made of. */
function pageSeen(seen: Extract<GotoSeen, { kind: 'page' }>): string {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(seen.text)?.[1]?.trim() ?? ''
  const words = unescapeHtml(seen.text.replace(/<(script|style|title)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
  const count = (tag: string, one: string, many: string) => {
    const found = seen.text.match(new RegExp(`<${tag}\\b`, 'gi'))?.length ?? 0
    return `${found} ${plural(found, one, many)}`
  }
  return [
    `Google answered its link with a page that names no address: ${seen.status}`,
    seen.contentType || 'no content type',
    `${seen.length} characters`,
    title === '' ? 'no title' : `titled "${title}"`,
    words === '' ? 'no words' : `saying "${words}"`,
    `${count('script', 'script', 'scripts')}, ${count('a', 'link', 'links')} and ${count('form', 'form', 'forms')}.`,
  ].join(', ')
}

function whenAsked(asked: GotoAnswer['asked'], shown: boolean): string {
  const still = shown ? 'still show' : 'no longer show'
  return `It was link ${asked.nth} asked of its results page, ${Math.round(asked.afterMs / 1000)} s after that opened, and the results ${still} it.`
}
