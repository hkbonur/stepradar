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
import { Button, Card, ErrorLine, Input, SavedNote, type SaveState } from './ui'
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

/** What Reddit's search read and kept, by query, over the same days (core/listenCounts.ts). */
type Searches = AccountPage['searches']

/** The subreddits search found someone in that the account does not listen in (core/communities.ts `subredditsToOffer`). */
type Offered = AccountPage['offered']

type ListenState = { status: 'idle' } | { status: 'sending' } | { status: 'done'; message: string } | { status: 'error'; message: string }

/**
 * Where an account listens (DESIGN.md, Account page): on Reddit the
 * subreddits the operator names, which the extension reads every hour, and
 * what its search of all of Reddit found; on a forum the categories the
 * listener met. Each community says whether its rules were read, when, and
 * what they say of self-promotion, and what the listener read and kept there
 * over the last LISTEN_COUNTS_DAYS. Listen now sweeps the account at once
 * instead of at the next hour.
 */
export function WhereItListens(props: { account: Doc<'accounts'>; communities: Communities; searches: Searches; offered: Offered }) {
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
      {place.platform !== 'forum' && <FoundBySearch place={place} searches={props.searches} />}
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
 * What the site's search found (Reddit's, X's, LinkedIn's), by query, read
 * and kept over the same days as the communities: a query that found a
 * customer is worth keeping in the product profile.
 */
function FoundBySearch(props: { place: Exclude<PlatformPlace, { platform: 'forum' }>; searches: Searches }) {
  return (
    <section aria-label="Found by search" className="mt-1 border-t border-mist pt-3 text-xs">
      <h3 className="font-medium text-graphite">Found by search</h3>
      <p className="mt-0.5 text-ash">
        {props.place.platform === 'reddit'
          ? 'Each hour it also searches all of Reddit for a few of your competitors and search terms, in turn.'
          : `Each hour it searches ${placeLabel(props.place)} for a few of your competitors and search terms, in turn.`}
        {props.searches.length === 0 && ' Nothing found yet.'}
      </p>
      {props.searches.length > 0 && (
        <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
          {props.searches.map((search) => (
            <li key={search.query} className="min-w-0 text-ash">
              <span className="font-mono text-graphite">{search.query}</span> · {search.count.read} read, {search.count.kept} found
            </li>
          ))}
        </ul>
      )}
    </section>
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
    // Reddit lists its subreddits above this, and a post on X or LinkedIn is in no community.
    if (props.account.platform !== 'forum') return null
    return <p className="text-sm text-ash">No category yet. Stepradar lists each one it meets, with what its rules say.</p>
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
                Rules checked {relativeTime(community.rules.at)} ·{' '}
                <span className="text-graphite">{MENTION_WORDS[community.rules.selfPromotion]}</span>
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ash">
            {countInWords(community.heard)}
            {keptNothing(community.heard) && <span className="text-graphite"> · Nobody found here.</span>}
          </p>
          {keptNothing(community.heard) && listensIn(props.account).some((name) => name === community.name) && (
            <ListensInButton
              account={props.account}
              next={listensIn(props.account).filter((name) => name !== community.name)}
              label={`Drop ${communityLabel(props.account.platform, community.name)}`}
              done={`Dropped ${communityLabel(props.account.platform, community.name)}.`}
            />
          )}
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
      <h3 className="font-medium text-graphite">Found someone where it does not listen</h3>
      <p className="mt-0.5 text-ash">Add one to read it every hour, not only when a search happens to find it.</p>
      <ul className="mt-1.5 space-y-1.5">
        {props.offered.map((entry) => (
          <li key={entry.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-graphite">
              {communityLabel('reddit', entry.name)} <span className="text-ash">· {entry.found} found</span>
            </span>
            <ListensInButton
              account={props.account}
              next={[...listensIn(props.account), entry.name]}
              label={`Add ${communityLabel('reddit', entry.name)}`}
              done={`Added ${communityLabel('reddit', entry.name)}.`}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

type ChangeState = { status: 'idle' } | { status: 'saving' } | { status: 'done'; message: string } | { status: 'error'; message: string }

/** One click that saves the account's subreddits as `next`, saying what it did or why it could not. */
function ListensInButton(props: { account: Doc<'accounts'>; next: string[]; label: string; done: string }) {
  const setListensIn = useMutation(api.private.accounts.setListensIn)
  const [state, setState] = React.useState<ChangeState>({ status: 'idle' })
  const change = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await setListensIn({ accountId: props.account._id, communities: props.next })
      setState({ status: 'done', message: props.done })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" busy={state.status === 'saving'} onClick={() => void change()}>
        {props.label}
      </Button>
      <span aria-live="polite" className="text-xs">
        {state.status === 'done' && <SavedNote>{state.message}</SavedNote>}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </span>
    </span>
  )
}
