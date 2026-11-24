import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import { LISTENS_IN_MAX, SELF_PROMOTION_LABELS, communityLabel, placeLabel, placeOf, plural } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, Card, ErrorLine, Input, SavedNote, type SaveState } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/** Where the account listens, each community with its rules as read (core/communities.ts `listensWhere`). */
export type Communities = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>['communities']

type ListenState = { status: 'idle' } | { status: 'sending' } | { status: 'done'; message: string } | { status: 'error'; message: string }

/**
 * Where an account listens (DESIGN.md, Account page): on Reddit the
 * subreddits the operator names, which the extension reads every hour; on a
 * forum the categories the listener met. Each community says whether its
 * rules were read, when, and what they say of self-promotion. Listen now
 * sweeps the account at once instead of at the next hour.
 */
export function WhereItListens(props: { account: Doc<'accounts'>; communities: Communities }) {
  const listenNow = useMutation(api.private.replies.listenNow)
  const [listen, setListen] = React.useState<ListenState>({ status: 'idle' })
  const reddit = props.account.platform === 'reddit'
  const send = async () => {
    if (listen.status === 'sending') return
    setListen({ status: 'sending' })
    try {
      await listenNow({ accountId: props.account._id })
      setListen({ status: 'done', message: 'Listening now. What it keeps waits in the inbox.' })
    } catch (caught) {
      setListen({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card
      title="Where it listens"
      description={
        reddit
          ? `Stepradar's extension reads each subreddit every hour, in your Chrome, ${LISTENS_IN_MAX} at most.`
          : `The listener reads the latest threads on ${placeLabel(placeOf(props.account))} every hour.`
      }
      actions={
        <Button size="sm" busy={listen.status === 'sending'} onClick={() => void send()}>
          Listen now
        </Button>
      }
    >
      <div aria-live="polite" className={cn('text-xs', { 'mb-4': listen.status === 'done' || listen.status === 'error' })}>
        {listen.status === 'done' && <SavedNote>{listen.message}</SavedNote>}
        {listen.status === 'error' && <ErrorLine>{listen.message}</ErrorLine>}
      </div>
      {reddit && <SubredditsForm accountId={props.account._id} saved={props.account.listensIn ?? []} />}
      <CommunityList account={props.account} communities={props.communities} />
    </Card>
  )
}

/**
 * The subreddits, as one field the operator types into. A save says how many
 * Stepradar kept, until the next edit, and the field takes the names as
 * kept (r/name, each once).
 */
export function SubredditsForm(props: { accountId: Id<'accounts'>; saved: string[] }) {
  const setListensIn = useMutation(api.private.accounts.setListensIn)
  const savedText = props.saved.map((name) => `r/${name}`).join(', ')
  const [text, setText] = React.useState(savedText)
  // What the field last took from the backend; null after a save, so the field takes the names as kept, even unchanged.
  const [shown, setShown] = React.useState<string | null>(savedText)
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  // What is saved changed (this save, or another tab's): the field shows it, and the confirmation stays.
  if (shown !== savedText) {
    setShown(savedText)
    setText(savedText)
  }
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      const kept = await setListensIn({ accountId: props.accountId, communities: text.split(/[\s,]+/) })
      setShown(null)
      setState({
        status: 'saved',
        message: kept === 0 ? 'Saved: it listens in no subreddit' : `Saved ${kept} ${plural(kept, 'subreddit', 'subreddits')}`,
      })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const id = React.useId()
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-1.5" noValidate>
      <label htmlFor={id} className="text-xs font-medium text-graphite">
        Subreddits
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={id}
          name="subreddits"
          value={text}
          placeholder="r/n8n, r/nocode"
          aria-describedby={`${id}-hint`}
          aria-invalid={state.status === 'error' || undefined}
          className="min-w-0 flex-1 basis-64"
          onChange={(event) => {
            setText(event.target.value)
            if (state.status !== 'saving') setState({ status: 'idle' })
          }}
        />
        <Button type="submit" variant="primary" busy={state.status === 'saving'}>
          Save<span className="sr-only"> the subreddits</span>
        </Button>
      </div>
      <span id={`${id}-hint`} className="text-xs text-ash">
        Names, r/name or links, separated by commas.
      </span>
      <div aria-live="polite">
        {state.status === 'saved' && <SavedNote>{state.message}</SavedNote>}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
    </form>
  )
}

/** Each community and what the listener knows of its rules; a forum with none met yet says so. */
export function CommunityList(props: { account: Doc<'accounts'>; communities: Communities }) {
  if (props.communities.length === 0) {
    if (props.account.platform === 'reddit') return null
    return <p className="text-sm text-ash">No category yet. The listener lists each one it meets, with what its rules say.</p>
  }
  return (
    <ul
      aria-label="Rules of each community"
      className={cn('divide-y divide-mist', { 'mt-4 border-t border-mist': props.account.platform === 'reddit' })}
    >
      {props.communities.map((community) => (
        <li key={community.name} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 text-sm">
          <span className="min-w-0 truncate font-medium">{communityLabel(props.account.platform, community.name)}</span>
          {community.rules.kind === 'unread' && <span className="text-xs text-ash">Rules not read yet</span>}
          {community.rules.kind === 'read' && (
            <span className="text-xs text-ash" title={community.rules.reason}>
              Rules read {relativeTime(community.rules.at)} ·{' '}
              <span className="text-graphite">{SELF_PROMOTION_LABELS[community.rules.selfPromotion]}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}
