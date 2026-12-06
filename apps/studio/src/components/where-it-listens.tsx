import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import {
  FORUM_SWEEP_WORDS,
  LISTENS_IN_MAX,
  LISTEN_COUNTS_DAYS,
  communityLabel,
  keptNothing,
  placeLabel,
  plural,
  type ListenCount,
  type PlatformPlace,
  type SelfPromotion,
} from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, ErrorLine, FIELD_LABEL, Input, SavedNote, type SaveState } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/**
 * The parts that say where an account listens (DESIGN.md, Account page),
 * shared by its page's Subreddits or Categories tab (account-communities.tsx)
 * and the setup's step: on Reddit the subreddits the operator names, as one
 * field, which the extension reads every hour; and each community with
 * whether its rules were read, what they say of self-promotion, and what the
 * listener read and kept there over the last LISTEN_COUNTS_DAYS.
 */

/** What a community's rules say of naming your own product, in the operator's words (shared SELF_PROMOTION). */
export const MENTION_WORDS = {
  allowed: 'Can mention your product',
  forbidden: 'Can’t mention your product',
  unknown: 'Rules don’t say',
} as const satisfies Record<SelfPromotion, string>

type AccountPage = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>

/** Where the account listens, each community with its rules as read (core/communities.ts `listensWhere`) and what was read and kept there. */
export type Communities = AccountPage['communities']

/** How the account listens, in a sentence: the extension on Reddit, X and LinkedIn, the forum's reader on a forum. */
export function listeningWords(place: PlatformPlace): string {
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
export function countInWords(count: ListenCount): string {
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
export function listensIn(account: Doc<'accounts'>): string[] {
  return account.listensIn ?? []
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
