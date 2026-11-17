import { api } from '@stepradar/convex/_generated/api'
import { SWITCHER_MESSAGE_LIMIT, communityLabel } from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Link } from '@tanstack/react-router'
import { AccountLabel } from './account-mark'
import { LIST_CARD, NewMark, UndoRow } from './list-card'
import { Button, ClampedText, ErrorLine, ExternalLinkButton, Pill, Textarea } from './ui'
import { relativeTime } from '@/lib/format'
import { useCardActions } from '@/lib/use-card-actions'

type SwitcherRow = FunctionReturnType<typeof api.private.today.view>['switchers']['shown'][number]

type SwitcherAction = 'contacted' | 'dismiss' | 'draft'

/**
 * Someone the listener found stuck with a competitor (ADR 0007), as one
 * card: who, which competitor and what they are stuck on, their post quoted
 * with a link to it, and their page, where the operator writes to them by
 * hand. The writer drafts a message only when the operator asks; Contacted
 * takes them off Today, and so does Let go, after a few seconds that Undo can
 * take back.
 */
export function SwitcherCard(props: { row: SwitcherRow; isNew: boolean; onDone: (message: string, focusStatus: boolean) => void }) {
  const contacted = useMutation(api.private.switchers.contacted)
  const dismiss = useMutation(api.private.switchers.dismiss)
  const draftMessage = useAction(api.private.switchers.draftMessage)
  const card = React.useRef<HTMLElement>(null)
  const actions = useCardActions<SwitcherAction>(card, props.onDone)
  const id = React.useId()
  const { switcher, account, who, profileUrl } = props.row
  const letGo = `Let ${who} go.`
  if (actions.leaving !== null) {
    return (
      <UndoRow
        ref={card}
        label={`${who}, stuck with ${switcher.stuckWith.competitor}`}
        message={actions.leaving}
        busy={actions.busy('dismiss')}
        onUndo={actions.undo}
      />
    )
  }
  return (
    <article ref={card} tabIndex={-1} aria-labelledby={id} className={LIST_CARD}>
      <div className="card-pad space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <Link to="/accounts/$accountId" params={{ accountId: account._id }} className="hover:underline">
            <AccountLabel account={account} />
          </Link>
          <span className="flex items-center gap-2">
            {props.isNew && <NewMark />}
            <Pill tint="alert-amber">Stuck with {switcher.stuckWith.competitor}</Pill>
          </span>
        </div>
        <p id={id} className="text-sm">
          <span className="font-medium">{switcher.author.name}</span> <span className="font-mono text-xs text-ash">{who}</span>:{' '}
          {switcher.stuckWith.problem}
        </p>
        <div className="rounded-lg bg-paper-warm px-3 py-2">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-ash">
            {switcher.community && <span>{communityLabel(account.platform, switcher.community)}</span>}
            <a
              href={switcher.url}
              target="_blank"
              rel="noreferrer"
              className="underline decoration-fog hover:text-ink hover:decoration-ink"
            >
              {relativeTime(switcher.postedAt)}
              <span className="sr-only">, open their post</span>
            </a>
          </p>
          {switcher.title && <h3 className="mt-1 text-sm font-medium">{switcher.title}</h3>}
          <ClampedText text={switcher.text} lines={6} more="Show the whole post" className="mt-1 text-sm text-graphite" />
        </div>
        {switcher.message !== undefined && (
          // A new draft replaces what the operator typed into the last one.
          <MessageDraft key={switcher.message.draftedAt} text={switcher.message.text} to={who} />
        )}
        {actions.state.status === 'error' && <ErrorLine>{actions.state.message}</ErrorLine>}
      </div>
      <div className="card-band flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {profileUrl === null ? (
            <p className="text-xs text-ash">Write to them from their post.</p>
          ) : (
            <ExternalLinkButton href={profileUrl} size="sm">
              Open {who}'s profile
            </ExternalLinkButton>
          )}
          <Button
            size="sm"
            variant="outline"
            busy={actions.busy('draft')}
            onClick={() => void actions.run('draft', () => draftMessage({ switcherId: switcher._id }), null)}
          >
            {switcher.message === undefined ? 'Draft a message' : 'Draft again'}
          </Button>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => actions.later('dismiss', letGo, () => dismiss({ switcherId: switcher._id }))}>
            Let go
            <span className="sr-only"> of {who}</span>
          </Button>
          <Button
            size="sm"
            variant="primary"
            busy={actions.busy('contacted')}
            onClick={() => void actions.run('contacted', () => contacted({ switcherId: switcher._id }), `Marked ${who} as contacted.`)}
          >
            Contacted
            <span className="sr-only"> {who}</span>
          </Button>
        </div>
      </div>
    </article>
  )
}

/** The drafted message, for the operator to change and copy; Stepradar sends nothing. */
function MessageDraft(props: { text: string; to: string }) {
  const [text, setText] = React.useState(props.text)
  const [copied, setCopied] = React.useState(false)
  const id = React.useId()
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
  }
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-xs font-medium text-graphite">
        Message to {props.to}, to send yourself
      </label>
      <Textarea
        id={id}
        value={text}
        rows={5}
        maxLength={SWITCHER_MESSAGE_LIMIT * 2}
        onChange={(event) => {
          setText(event.target.value)
          setCopied(false)
        }}
      />
      <div className="flex items-center gap-3">
        <Button size="sm" variant="outline" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
          <span className="sr-only"> your message to {props.to}</span>
        </Button>
        <p className="text-xs text-ash">Many communities treat an unasked product message as spam: read their rules first.</p>
      </div>
    </div>
  )
}
