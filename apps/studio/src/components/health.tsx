import { extensionSeen } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { StatusDot, type StatusTone } from './ui'
import { cn } from '@/lib/cn'
import { SETTINGS_SECTIONS, type SettingsSection } from '@/lib/settings-sections'
import type { Inbox } from '@/lib/use-inbox'

/**
 * How Stepradar stands, at the foot of the sidebar (DESIGN.md, Shell): one
 * line with one dot, the most pressing of the Claude session, the extension
 * and the agents. Amber where the operator is needed, green while the agents
 * work, grey while all is quiet. It leads to where that is set up or read:
 * the session's and the extension's sections in Settings, else Activity.
 */

/** Green while the extension asked for work lately; silent past the shared window, amber where an account reads through it. */
export function extensionTone(status: Inbox['status']['extension'], now: number): StatusTone {
  if (extensionSeen(status.lastSeenAt, now)) return 'ok'
  return status.needed ? 'waits' : 'off'
}

/** A session matters only where the agents ask it: in mock mode a closed one waits on nothing. */
export function sessionTone(session: Inbox['status']['session']): StatusTone {
  if (session.listening) return 'ok'
  return session.needed ? 'waits' : 'off'
}

/** The agents as Activity sums them: working now, something waits on the operator, or idle. */
type AgentsState = 'working' | 'waits' | 'idle'

/** The one line: what it says, its dot, and where it leads. */
type HealthLine =
  | { tone: StatusTone; text: string; to: '/activity' }
  | { tone: StatusTone; text: string; to: '/settings'; section: SettingsSection }

/** What waits on the operator first (the session, then the extension), else what the agents do. */
function healthLine(status: Inbox['status'], agents: AgentsState, now: number): HealthLine {
  if (sessionTone(status.session) === 'waits') {
    return { tone: 'waits', text: 'Claude Code isn’t listening', to: '/settings', section: SETTINGS_SECTIONS.session }
  }
  if (extensionTone(status.extension, now) === 'waits') {
    return { tone: 'waits', text: 'Waiting for Chrome', to: '/settings', section: SETTINGS_SECTIONS.extension }
  }
  if (agents === 'working') return { tone: 'ok', text: 'Working', to: '/activity' }
  if (agents === 'waits') return { tone: 'waits', text: 'Waits on you', to: '/activity' }
  return { tone: 'off', text: 'Idle', to: '/activity' }
}

export function Health(props: { status: Inbox['status']; agents: AgentsState; now: number; collapsed: boolean }) {
  const line = healthLine(props.status, props.agents, props.now)
  const className = cn(
    'flex items-center gap-2 rounded-md text-[13px] text-graphite outline-none hover:bg-paper-warm focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset',
    { 'mx-auto size-8 justify-center': props.collapsed, 'h-[30px] px-2': !props.collapsed }
  )
  const label = props.collapsed ? line.text : undefined
  const words = (
    <>
      <StatusDot tone={line.tone} className="mx-1" />
      <span className={cn('truncate', { 'sr-only': props.collapsed })}>{line.text}</span>
    </>
  )
  if (line.to === '/activity') {
    return (
      <Link to="/activity" aria-label={label} title={label} className={className}>
        {words}
      </Link>
    )
  }
  return (
    <Link to="/settings" search={{ id: line.section }} aria-label={label} title={label} className={className}>
      {words}
    </Link>
  )
}
