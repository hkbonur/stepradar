import { extensionSeen } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { StatusDot, type StatusTone } from './ui'
import { cn } from '@/lib/cn'
import { formatAge } from '@/lib/format'
import { SETTINGS_ANCHORS, type SettingsAnchor } from '@/lib/settings-anchors'
import type { Inbox } from '@/lib/use-inbox'

/**
 * What Stepradar works with, at the foot of the sidebar (DESIGN.md, Shell):
 * the extension, the Claude session and the agents, a dot and a few words
 * each. Green while it works, amber where the operator is needed, grey where
 * nothing needs it (mock mode, no account that reads through it). Each row
 * leads to where it is set up or read: the extension's and the session's to
 * their cards in Settings, the agents' to Activity.
 */

/** Green while the extension asked for work lately; silent past the shared window, amber where an account reads through it. */
export function extensionTone(status: Inbox['status']['extension'], now: number): StatusTone {
  if (extensionSeen(status.lastSeenAt, now)) return 'ok'
  return status.needed ? 'waits' : 'off'
}

function extensionLine(status: Inbox['status']['extension'], now: number): { tone: StatusTone; text: string } {
  const tone = extensionTone(status, now)
  if (status.lastSeenAt === null) return { tone, text: 'not connected' }
  const ago = now - status.lastSeenAt
  return { tone, text: ago < 60_000 ? 'just now' : `${formatAge(ago)} ago` }
}

/** A session matters only where the agents ask it: in mock mode a closed one waits on nothing. */
export function sessionTone(session: Inbox['status']['session']): StatusTone {
  if (session.listening) return 'ok'
  return session.needed ? 'waits' : 'off'
}

/** The agents as Activity sums them: working now, something waits on the operator, or idle. */
type AgentsState = 'working' | 'waits' | 'idle'

const AGENT_LINES: Record<AgentsState, { tone: StatusTone; text: string }> = {
  working: { tone: 'ok', text: 'working' },
  waits: { tone: 'waits', text: 'waits on you' },
  idle: { tone: 'off', text: 'idle' },
}

/** Where a row leads: a card in Settings, or Activity, which has no entry of its own and so lights this row while open. */
type RowTarget = { to: '/settings'; hash: SettingsAnchor; opens: string } | { to: '/activity'; opens: string }

export function Health(props: { status: Inbox['status']; agents: AgentsState; now: number; collapsed: boolean }) {
  const rows: { name: string; tone: StatusTone; text: string; mono: boolean; target: RowTarget }[] = [
    {
      name: 'Chrome extension',
      ...extensionLine(props.status.extension, props.now),
      mono: props.status.extension.lastSeenAt !== null,
      target: { to: '/settings', hash: SETTINGS_ANCHORS.extension, opens: 'Open its settings' },
    },
    {
      name: 'Claude Code',
      tone: sessionTone(props.status.session),
      text: props.status.session.listening ? 'listening' : 'not listening',
      mono: false,
      target: { to: '/settings', hash: SETTINGS_ANCHORS.session, opens: 'Open its settings' },
    },
    { name: 'Agents', ...AGENT_LINES[props.agents], mono: false, target: { to: '/activity', opens: 'Open Activity' } },
  ]
  return (
    <ul
      className={cn('mt-2 flex flex-col gap-1 border-t border-mist pt-2 text-xs text-graphite', {
        'items-center px-0': props.collapsed,
        'px-1.5': !props.collapsed,
      })}
    >
      {rows.map((row) => {
        const className = cn(
          'flex items-center gap-2 rounded-md outline-none hover:bg-hairline-strong focus-visible:ring-2 focus-visible:ring-ash',
          {
            // On the rail the dot alone is the link, so it takes an icon's hit area.
            'size-8 justify-center': props.collapsed,
            'h-6 w-full px-1': !props.collapsed,
          }
        )
        const label = props.collapsed ? `${row.name}: ${row.text}. ${row.target.opens}` : undefined
        const words = (
          <>
            <StatusDot tone={row.tone} />
            <span className={cn('truncate', { 'sr-only': props.collapsed })}>{row.name}</span>
            <span
              className={cn('ml-auto shrink-0 text-ash', {
                'sr-only': props.collapsed,
                'font-mono text-[11px] tabular': row.mono,
                'font-medium text-alert-amber-deep': row.tone === 'waits',
              })}
            >
              {row.text}
            </span>
          </>
        )
        return (
          <li key={row.name} className="flex" title={props.collapsed ? `${row.name}: ${row.text}` : undefined}>
            {row.target.to === '/activity' ? (
              <Link to="/activity" aria-label={label} className={className} activeProps={{ className: 'bg-hairline-strong text-ink' }}>
                {words}
              </Link>
            ) : (
              <Link to="/settings" hash={row.target.hash} aria-label={label} className={className}>
                {words}
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}
