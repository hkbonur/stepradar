import { ChatsCircleIcon, RedditLogoIcon } from '@phosphor-icons/react'
import { handleOf, placeOf, type Forum, type Platform } from '@stepradar/shared'

/** An account as a row names it: its handle, and a forum account its forum (shared `placeOf`). */
type AccountNamed = { platform: Platform; forum?: Forum; handle: string }
import { cn } from '@/lib/cn'

/** What an account's agents are doing, as its mark shows it. */
export type AccountState = 'idle' | 'working' | 'paused'

/** A paused account rests, even with jobs waiting in its queue; else it works while a job is queued or running. */
export function accountState(account: { working: boolean; paused: boolean }): AccountState {
  if (account.paused) return 'paused'
  return account.working ? 'working' : 'idle'
}

/** Each platform's logo at a size; every forum shares one mark. */
const LOGOS: Record<Platform, (props: { size: number }) => React.ReactNode> = {
  reddit: (props) => <RedditLogoIcon size={props.size} weight="bold" />,
  forum: (props) => <ChatsCircleIcon size={props.size} weight="bold" />,
}

/**
 * Whose a row is: the platform's logo in monochrome graphite on a round
 * paper-warm chip, beside the handle (DESIGN.md, identity rule). A working
 * account carries a note-blue dot; a paused one is fog. Hidden from screen
 * readers: the handle beside it says whose it is.
 */
export function AccountMark(props: { platform: Platform; size: number; state: AccountState; className?: string }) {
  const Logo = LOGOS[props.platform]
  return (
    <span
      aria-hidden
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full border border-mist bg-paper-warm',
        props.state === 'paused' ? 'text-fog' : 'text-graphite',
        props.className
      )}
      style={{ width: props.size, height: props.size }}
    >
      <Logo size={Math.round(props.size * 0.55)} />
      {props.state === 'working' && (
        <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-paper bg-note-blue" />
      )}
    </span>
  )
}

/**
 * An account's handle where it is read among others, and on a forum the
 * forum's name, quieter (shared `accountInWords`): one handle can sit on
 * several forums under the same mark.
 */
export function AccountName(props: { account: AccountNamed; className?: string }) {
  const place = placeOf(props.account)
  return (
    <span className={props.className}>
      {handleOf(props.account)}
      {place.platform === 'forum' && <span className="font-normal text-ash"> on {place.forum.name}</span>}
    </span>
  )
}

/** Whose an item is, at the top of its card: the account's mark beside its handle. */
export function AccountLabel(props: { account: AccountNamed; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 font-medium text-graphite', props.className)}>
      <AccountMark platform={props.account.platform} size={18} state="idle" />
      <AccountName account={props.account} className="truncate" />
    </span>
  )
}
