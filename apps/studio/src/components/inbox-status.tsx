import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { accountInWords, handleOf, plural } from '@stepradar/shared'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { Button } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'
import type { Inbox } from '@/lib/use-inbox'

/**
 * The inbox's status strip (DESIGN.md, Inbox): what Stepradar works with, a
 * dot and a few words each (the extension, the session), the last sweep,
 * and Listen now, which sweeps every active account, or the one the inbox
 * is filtered to, now instead of at the next hour.
 */

/** How long the extension may be silent before the strip says so; the inbox's blocker opens at the same time. */
const EXTENSION_QUIET_MS = 15 * 60_000

type Tone = 'ok' | 'waits' | 'off'

const DOTS: Record<Tone, string> = { ok: 'bg-field-green', waits: 'bg-alert-amber', off: 'bg-fog' }

function Dot(props: { tone: Tone }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOTS[props.tone])} />
}

function extensionLine(status: Inbox['status']['extension'], now: number): { tone: Tone; text: string } {
  if (status.lastSeenAt === null) return { tone: status.needed ? 'waits' : 'off', text: 'not connected' }
  const tone = now - status.lastSeenAt <= EXTENSION_QUIET_MS ? 'ok' : status.needed ? 'waits' : 'off'
  return { tone, text: `seen ${relativeTime(status.lastSeenAt, now)}` }
}

/** A session matters only where the agents ask it: in mock mode a closed one waits on nothing. */
function sessionTone(session: Inbox['status']['session']): Tone {
  if (session.listening) return 'ok'
  return session.needed ? 'waits' : 'off'
}

export function InboxStatus(props: { status: Inbox['status']; now: number; accountId: Id<'accounts'> | null }) {
  const { status } = props
  const extension = extensionLine(status.extension, props.now)
  const sweep = status.lastSweep
  return (
    <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-mist bg-paper-tint px-4 py-2.5 text-xs text-graphite sm:px-6">
      <span className="flex items-center gap-1.5">
        <Dot tone={extension.tone} />
        Chrome extension · {extension.text}
      </span>
      <span className="flex items-center gap-1.5">
        <Dot tone={sessionTone(status.session)} />
        Claude Code · {status.session.listening ? 'listening' : 'not listening'}
      </span>
      <span className="tabular">
        {sweep === null
          ? 'No sweep yet'
          : `Last sweep ${formatDateTime(sweep.at)} · ${handleOf(sweep.account)} · read ${sweep.read} ${plural(sweep.read, 'thread', 'threads')}, kept ${sweep.kept}`}
      </span>
      <ListenNow accountId={props.accountId} />
    </footer>
  )
}

type ListenState = { status: 'idle' } | { status: 'sending' } | { status: 'done'; message: string; failed: boolean }

/** Listen now for the accounts not paused, or the one the inbox shows; what each refused, in its own words. */
function ListenNow(props: { accountId: Id<'accounts'> | null }) {
  const accounts = useQuery(api.private.accounts.list, {})
  const listenNow = useMutation(api.private.replies.listenNow)
  const [state, setState] = React.useState<ListenState>({ status: 'idle' })
  const targets = (accounts ?? []).filter((account) => (props.accountId === null ? !account.paused : account._id === props.accountId))
  const send = () => {
    setState({ status: 'sending' })
    void Promise.allSettled(targets.map((account) => listenNow({ accountId: account._id }))).then((results) => {
      const refused = results.flatMap((result, index) => {
        const account = targets[index]
        if (result.status === 'fulfilled' || account === undefined) return []
        return [`${accountInWords(account)}: ${errorMessage(result.reason)}`]
      })
      const listening = results.length - refused.length
      const started = listening === 0 ? [] : [`Listening for ${listening} ${plural(listening, 'account', 'accounts')}.`]
      setState({ status: 'done', message: [...started, ...refused].join(' '), failed: refused.length > 0 })
    })
  }
  return (
    <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
      <span aria-live="polite" className={cn({ 'text-signal-red-deep': state.status === 'done' && state.failed })}>
        {state.status === 'done' && state.message}
      </span>
      <Button size="sm" variant="ghost" busy={state.status === 'sending'} disabled={targets.length === 0} onClick={send}>
        Listen now
      </Button>
    </span>
  )
}
