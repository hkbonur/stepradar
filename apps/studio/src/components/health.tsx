import { extensionSeen } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/cn'
import { formatAge } from '@/lib/format'
import type { Inbox } from '@/lib/use-inbox'

/**
 * What Stepradar works with, at the foot of the sidebar (DESIGN.md, Shell):
 * the extension, the Claude session and the agents, a dot and a few words
 * each. Green while it works, amber where the operator is needed, grey where
 * nothing needs it (mock mode, no account that reads through it). The
 * agents' row leads to Activity.
 */

type Tone = 'ok' | 'waits' | 'off'

const DOTS: Record<Tone, string> = { ok: 'bg-field-green', waits: 'bg-alert-amber', off: 'bg-fog' }

function extensionLine(status: Inbox['status']['extension'], now: number): { tone: Tone; text: string } {
  if (status.lastSeenAt === null) return { tone: status.needed ? 'waits' : 'off', text: 'not connected' }
  // Silent past the shared window, it turns amber as the inbox's blocker opens.
  const tone = extensionSeen(status.lastSeenAt, now) ? 'ok' : status.needed ? 'waits' : 'off'
  const ago = now - status.lastSeenAt
  return { tone, text: ago < 60_000 ? 'just now' : `${formatAge(ago)} ago` }
}

/** A session matters only where the agents ask it: in mock mode a closed one waits on nothing. */
function sessionLine(session: Inbox['status']['session']): { tone: Tone; text: string } {
  if (session.listening) return { tone: 'ok', text: 'listening' }
  return { tone: session.needed ? 'waits' : 'off', text: 'not listening' }
}

/** The agents as Activity sums them: working now, something waits on the operator, or idle. */
type AgentsState = 'working' | 'waits' | 'idle'

const AGENT_LINES: Record<AgentsState, { tone: Tone; text: string }> = {
  working: { tone: 'ok', text: 'working' },
  waits: { tone: 'waits', text: 'waits on you' },
  idle: { tone: 'off', text: 'idle' },
}

export function Health(props: { status: Inbox['status']; agents: AgentsState; now: number; collapsed: boolean }) {
  const rows = [
    {
      name: 'Chrome extension',
      ...extensionLine(props.status.extension, props.now),
      mono: props.status.extension.lastSeenAt !== null,
      to: null,
    },
    { name: 'Claude Code', ...sessionLine(props.status.session), mono: false, to: null },
    { name: 'Agents', ...AGENT_LINES[props.agents], mono: false, to: '/activity' as const },
  ]
  return (
    <ul
      className={cn('mt-2 flex flex-col gap-2 border-t border-mist pt-3 text-xs text-graphite', {
        'items-center px-0': props.collapsed,
        'px-2.5': !props.collapsed,
      })}
    >
      {rows.map((row) => {
        const words = (
          <>
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOTS[row.tone])} />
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
        const title = props.collapsed ? `${row.name}: ${row.text}` : undefined
        return (
          <li key={row.name} className="flex" title={title}>
            {row.to === null ? (
              <span className="flex w-full items-center gap-2">{words}</span>
            ) : (
              <Link
                to={row.to}
                aria-label={props.collapsed ? `${row.name}: ${row.text}. Open Activity` : undefined}
                className={cn('flex items-center gap-2 rounded-md hover:bg-hairline-strong', {
                  // On the rail the dot alone is the link, so it takes an icon's hit area.
                  'size-8 justify-center': props.collapsed,
                  '-mx-1 w-[calc(100%+0.5rem)] px-1': !props.collapsed,
                })}
                activeProps={{ className: 'bg-hairline-strong text-ink' }}
              >
                {words}
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}
