import { api } from '@stepradar/convex/_generated/api'
import { LISTEN_COMMAND } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import type { FunctionReturnType } from 'convex/server'
import type React from 'react'
import { CopyButton } from './copy-button'
import { Mono } from './ui'
import type { Inbox } from '@/lib/use-inbox'

/**
 * What the open item's kinds share (components/open-item.tsx): how an action
 * tells the page what it did, and the parts every kind shows above its own:
 * the line of where and when, the title, a sentence someone said.
 */

/** What the page does with an action's outcome: says it, and opens the next item when this one leaves the list. */
export interface ItemActions {
  /** It went through: say so, and when `leaves`, open the next item. */
  done: (message: string, leaves: boolean) => void
  /** It waits a few seconds for Undo: the item leaves the list now, and is sent once the window runs out. */
  later: (message: string, send: () => Promise<unknown>) => void
}

/** The item as the backend reads it whole (core/inbox.ts `inboxItem`). */
export type Open = NonNullable<FunctionReturnType<typeof api.private.inbox.item>>

/** The title of the open item: the page's second heading, focusable so the page can hand focus to it. */
export function OpenTitle(props: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={props.id} tabIndex={-1} className="text-[1.1875rem] leading-snug font-semibold tracking-[-0.01em] text-balance outline-none">
      {props.children}
    </h2>
  )
}

/** The line above the title: where, who and when, then a link to it on its site. */
export function MetaLine(props: { parts: (string | null)[]; href: string; site: string; onOpen?: () => void }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-ash">
      {props.parts
        .filter((part) => part !== null)
        .map((part) => (
          <span key={part}>{part} ·</span>
        ))}
      <a
        href={props.href}
        target="_blank"
        rel="noreferrer"
        onClick={props.onOpen}
        className="inline-flex items-center gap-1 rounded-sm text-graphite underline decoration-fog underline-offset-2 outline-none hover:text-ink hover:decoration-ink focus-visible:ring-2 focus-visible:ring-ash pointer-coarse:min-h-11"
      >
        Open on {props.site}
        <ArrowSquareOutIcon aria-hidden size={12} />
      </a>
    </p>
  )
}

/** One sentence someone read before the operator: the judge's, or what a switcher is stuck on. */
export function Said(props: { who: string; children: React.ReactNode }) {
  return (
    <p className="text-[13px] text-graphite">
      <span className="font-semibold">{props.who}</span> {props.children}
    </p>
  )
}

/** Whether Claude Code answers for Stepradar, as the inbox's status strip reads it. */
export type SessionState = Inbox['status']['session']

/**
 * Said beside an ask that waits for the session while no session listens:
 * the session blocker's words (core/inbox.ts), so the operator knows nothing
 * comes until they run the listen command.
 */
export function SessionAway(props: { session: SessionState }) {
  if (!props.session.needed || props.session.listening) return null
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-alert-amber-deep">
      Claude Code is not listening, so this waits. Run <Mono>{LISTEN_COMMAND}</Mono> in Claude Code.
      <CopyButton text={LISTEN_COMMAND} what="the listen command" size="sm" />
    </p>
  )
}
