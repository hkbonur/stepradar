import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import {
  FORUM_SWEEP_WORDS,
  LISTENS_IN_MAX,
  LISTEN_COUNTS_DAYS,
  communityLabel,
  keptNothing,
  placeLabel,
  placeOf,
  plural,
  type ListenCount,
  type PlatformPlace,
  type SelfPromotion,
} from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { AccountSearches, type Asked } from './account-searches'
import { Button, Card, ErrorLine, FIELD_LABEL, Input, SavedNote, type SaveState } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/** What a community's rules say of naming your own product, in the operator's words (shared SELF_PROMOTION). */
const MENTION_WORDS = {
  allowed: 'Can mention your product',
  forbidden: 'Can’t mention your product',
  unknown: 'Rules don’t say',
} as const satisfies Record<SelfPromotion, string>

type AccountPage = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>

/** Where the account listens, each community with its rules as read (core/communities.ts `listensWhere`) and what was read and kept there. */
export type Communities = AccountPage['communities']

/** The subreddits search found someone in that the account does not listen in (core/communities.ts `subredditsToOffer`). */
type Offered = AccountPage['offered']

type ListenState = { status: 'idle' } | { status: 'sending' } | { status: 'done'; message: string } | { status: 'error'; message: string }

/**
 * Where an account listens (DESIGN.md, Account page): on Reddit the
 * subreddits the operator names, which the extension reads every hour; on
 * Reddit, X and LinkedIn what the site's search asks for and what each query
 * found (`AccountSearches`), which the operator edits or has Claude propose;
 * on a forum the categories the listener met. Each community says whether
 * its rules were read, when, and what they say of self-promotion, and what
 * the listener read and kept there over the last LISTEN_COUNTS_DAYS. Listen
 * now sweeps the account at once instead of at the next hour.
 */
export function WhereItListens(props: { account: Doc<'accounts'>; communities: Communities; asked: Asked; offered: Offered }) {
  const listenNow = useMutation(api.private.replies.listenNow)
  const [listen, setListen] = React.useState<ListenState>({ status: 'idle' })
  const place = placeOf(props.account)
  const reddit = place.platform === 'reddit'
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
      description={listeningWords(place)}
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
      {place.platform !== 'forum' && <AccountSearches account={props.account} site={place.platform} asked={props.asked} />}
      {reddit && props.offered.length > 0 && <OfferedSubreddits account={props.account} offered={props.offered} />}
    </Card>
  )
}

/** How the account listens, as the card says it: the extension on Reddit, X and LinkedIn, the forum's reader on a forum. */
function listeningWords(place: PlatformPlace): string {
  switch (place.platform) {
    case 'reddit':
      return `Stepradar's extension reads each subreddit every hour, in your Chrome, ${LISTENS_IN_MAX} at most.`
    case 'x':
    case 'linkedin':
      return `Stepradar's extension searches ${placeLabel(place)} every hour, in your Chrome. A post there is in no community, so there are no rules to read.`
    case 'forum':
      return FORUM_SWEEP_WORDS[place.forum.software]
  }
}

/** What the listener read and kept in a place over the last LISTEN_COUNTS_DAYS, in words. */
function countInWords(count: ListenCount): string {
  if (count.read === 0) return `Nothing read in ${LISTEN_COUNTS_DAYS} days`
  return `Read ${count.read}, found ${count.kept} in ${LISTEN_COUNTS_DAYS} days`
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
      <label htmlFor={id} className={FIELD_LABEL}>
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
        {/*
         * Primary once there is something to save. Never disabled for being unchanged: the save refills the field, and a
         * button that turned disabled under the keyboard would drop its focus to the page.
         */}
        <Button type="submit" variant={text === savedText ? 'outline' : 'primary'} busy={state.status === 'saving'}>
          Save<span className="sr-only"> the subreddits</span>
        </Button>
      </div>
      <span id={`${id}-hint`} className="text-xs text-ash">
        Names, r/name or links, separated by commas: {props.saved.length} of {LISTENS_IN_MAX}.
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
    // Reddit lists its subreddits above this, and a post on X or LinkedIn is in no community.
    if (props.account.platform !== 'forum') return null
    return <p className="text-[13px] text-ash">No category yet. Stepradar lists each one it meets, with what its rules say.</p>
  }
  return (
    <ul
      aria-label="Rules of each community"
      className={cn('divide-y divide-mist', { 'mt-4 border-t border-mist': props.account.platform === 'reddit' })}
    >
      {props.communities.map((community) => (
        <li key={community.name} className="py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
            <span className="min-w-0 truncate font-medium">{communityLabel(props.account.platform, community.name)}</span>
            {community.rules.kind === 'unread' && <span className="text-xs text-ash">Rules not checked yet</span>}
            {community.rules.kind === 'read' && (
              <span className="text-xs text-ash" title={community.rules.reason}>
                <span className="text-graphite">{MENTION_WORDS[community.rules.selfPromotion]}</span> · rules checked{' '}
                {relativeTime(community.rules.at)}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p className="text-xs text-ash">
              {countInWords(community.heard)}
              {keptNothing(community.heard) && <span className="text-graphite"> · Nobody found here.</span>}
            </p>
            {listensIn(props.account).some((name) => name === community.name) && (
              <RemoveSubreddit account={props.account} name={community.name} />
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** The subreddits a Reddit account listens in, as saved. */
function listensIn(account: Doc<'accounts'>): string[] {
  return account.listensIn ?? []
}

/** Where search found someone in a subreddit the account does not listen in, each with Add. */
function OfferedSubreddits(props: { account: Doc<'accounts'>; offered: Offered }) {
  return (
    <section aria-label="Found elsewhere" className="mt-3 border-t border-mist pt-3 text-xs">
      <h3 className={FIELD_LABEL}>Found someone where it does not listen</h3>
      <p className="mt-0.5 text-ash">Add one to read it every hour, not only when a search happens to find it.</p>
      <ul className="mt-1.5 space-y-1.5">
        {props.offered.map((entry) => (
          <li key={entry.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-graphite">
              {communityLabel('reddit', entry.name)} <span className="text-ash">· {entry.found} found</span>
            </span>
            {listensIn(props.account).length < LISTENS_IN_MAX ? (
              <AddSubreddit account={props.account} name={entry.name} />
            ) : (
              <span className="text-ash">It listens in {LISTENS_IN_MAX} already: remove one to add this.</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

type ChangeState = { status: 'idle' } | { status: 'saving' } | { status: 'done'; message: string } | { status: 'error'; message: string }

/** One click that saves the account's subreddits as `next`, and what it did, in `done`'s words, or why it could not. */
function useListensInChange(account: Doc<'accounts'>, next: string[], done: string) {
  const setListensIn = useMutation(api.private.accounts.setListensIn)
  const [state, setState] = React.useState<ChangeState>({ status: 'idle' })
  const change = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await setListensIn({ accountId: account._id, communities: next })
      setState({ status: 'done', message: done })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return { state, change }
}

/** What a click on a subreddit's button did, said politely beside it. */
function ChangeNote(props: { state: ChangeState }) {
  const { state } = props
  return (
    <span aria-live="polite" className="text-xs">
      {state.status === 'done' && <SavedNote>{state.message}</SavedNote>}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </span>
  )
}

/** Remove, closing a subreddit's row: a ghost label that meets the column's right edge, what it did said before it. */
function RemoveSubreddit(props: { account: Doc<'accounts'>; name: string }) {
  const label = communityLabel('reddit', props.name)
  const next = listensIn(props.account).filter((name) => name !== props.name)
  const { state, change } = useListensInChange(props.account, next, `Removed ${label}.`)
  return (
    <span className="ml-auto inline-flex flex-wrap items-center gap-2">
      <ChangeNote state={state} />
      <Button size="sm" variant="ghost" busy={state.status === 'saving'} onClick={() => void change()} className="-mr-2.5">
        Remove<span className="sr-only"> {label}</span>
      </Button>
    </span>
  )
}

/** Add, beside a subreddit search found someone in. */
function AddSubreddit(props: { account: Doc<'accounts'>; name: string }) {
  const label = communityLabel('reddit', props.name)
  const { state, change } = useListensInChange(props.account, [...listensIn(props.account), props.name], `Added ${label}.`)
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" busy={state.status === 'saving'} onClick={() => void change()}>
        Add<span className="sr-only"> {label}</span>
      </Button>
      <ChangeNote state={state} />
    </span>
  )
}
