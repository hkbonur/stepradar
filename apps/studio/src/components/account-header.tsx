import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { accountInWords, handleOf, placeLabel, placeOf, plural } from '@stepradar/shared'
import { DotsThreeIcon } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import React from 'react'
import { AccountMark, accountState } from './account-mark'
import { DeleteAccount } from './delete-account'
import type { Queued } from './queued-action'
import { Button, Pill } from './ui'
import { cn } from '@/lib/cn'
import { useInbox, waitingFor } from '@/lib/use-inbox'

/**
 * The account page's bar (DESIGN.md, Account page): the account's mark and
 * handle, where it is, what waits in the inbox for it (a link to the inbox
 * filtered to it), the page's tabs, then Listen now, which sweeps the
 * account at once instead of at the next hour, Pause or Resume, and the menu
 * that deletes it. What each did is said in the line under the bar. While a
 * community the operator opened takes the page on a narrow screen, the tabs
 * and the actions wait at its list.
 */
export function AccountHeader(props: {
  account: Doc<'accounts'>
  working: boolean
  tabs: React.ReactNode
  itemOpen: boolean
  queued: Queued
}) {
  const { account, queued } = props
  const setPaused = useMutation(api.private.accounts.setPaused)
  const listenNow = useMutation(api.private.replies.listenNow)
  return (
    <header className="relative flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-mist px-4 py-1.5 sm:px-5">
      <AccountMark platform={account.platform} size={16} bare state={accountState({ working: props.working, paused: account.paused })} />
      <h1 className="min-w-0 truncate text-metric">{handleOf(account)}</h1>
      <span className="text-[13px] text-ash">on {placeLabel(placeOf(account))}</span>
      {account.paused && <Pill>Paused</Pill>}
      <WaitingLink account={account} />
      <nav aria-label="Show" className={cn('flex flex-wrap gap-1', { 'hidden lg:flex': props.itemOpen })}>
        {props.tabs}
      </nav>
      <div className={cn('ml-auto flex items-center gap-2', { 'hidden lg:flex': props.itemOpen })}>
        <Button
          size="sm"
          busy={queued.busy('listen')}
          onClick={() =>
            void queued.run('listen', () => listenNow({ accountId: account._id }), 'Listening now. What it keeps waits in the inbox.')
          }
        >
          Listen now
        </Button>
        <Button
          size="sm"
          variant={account.paused ? 'primary' : 'outline'}
          busy={queued.busy('pause')}
          onClick={() =>
            void queued.run(
              'pause',
              () => setPaused({ accountId: account._id, paused: !account.paused }),
              account.paused
                ? `${accountInWords(account)} is working again.`
                : `${accountInWords(account)} is paused: nothing listens or drafts for it until you resume.`
            )
          }
        >
          {account.paused ? 'Resume' : 'Pause'}
        </Button>
        <AccountMenu account={account} />
      </div>
    </header>
  )
}

/**
 * What waits in the inbox for the account, its blockers too (lib/use-inbox.ts `waitingFor`), a link to the inbox
 * filtered to it. Nothing while nothing waits: the bar says only what asks for the operator.
 */
function WaitingLink(props: { account: Doc<'accounts'> }) {
  const inbox = useInbox()
  if (inbox === undefined) return null
  const count = waitingFor(inbox, props.account._id)
  if (count === 0) return null
  return (
    <Link
      to="/"
      search={{ account: props.account._id }}
      className="rounded-sm text-[13px] font-medium text-alert-amber-deep outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
    >
      <span className="tabular">{count}</span> {plural(count, 'waits', 'wait')} in the inbox
    </Link>
  )
}

/**
 * The account's menu: a button that opens a small panel over the page with
 * Delete account and its inline confirm. Escape or a press outside closes it,
 * and Escape hands focus back to the button.
 */
function AccountMenu(props: { account: Doc<'accounts'> }) {
  const [open, setOpen] = React.useState(false)
  const wrap = React.useRef<HTMLDivElement>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const panelId = React.useId()
  React.useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return (
    // The panel hangs from the header's right edge (the header is its positioned parent), so on a phone, where the
    // buttons wrap under the handle, it still stays on the page.
    <div
      ref={wrap}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        setOpen(false)
        trigger.current?.focus()
      }}
    >
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-label={`More for ${accountInWords(props.account)}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <DotsThreeIcon aria-hidden size={16} weight="bold" />
      </Button>
      {open && (
        <div
          id={panelId}
          className="absolute top-full right-0 z-10 mt-2 w-full max-w-96 rounded-lg border border-mist bg-paper p-3 shadow-lg"
        >
          <DeleteAccount accountId={props.account._id} title={accountInWords(props.account)} />
        </div>
      )}
    </div>
  )
}
