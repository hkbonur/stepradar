import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import {
  REPLY_STATUS_LABELS,
  postedItemOf,
  repliesLeft,
  wentOutAt,
  webSiteOf,
  type Platform,
  placeLabel,
  type PlatformPlace,
} from '@stepradar/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { z } from 'zod'
import { AccountFrame } from '@/components/account-frame'
import { FoundCard } from '@/components/found-card'
import { ReplyEditor, ThreadQuote, answering } from '@/components/reply-editor'
import {
  Button,
  Card,
  CardList,
  Collapsible,
  Empty,
  ErrorLine,
  Field,
  type FormState,
  Input,
  Meter,
  MockNote,
  Skeleton,
  TabNav,
  Textarea,
} from '@/components/ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { plural, relativeTime } from '@/lib/format'

/** The page's lists, each a tab, named by the reply status's own label, and last the threads the classifier dropped. */
const VIEWS = ['waiting', 'unread', 'heard', 'posted', 'skipped', 'dropped'] as const
type RepliesView = (typeof VIEWS)[number]

const searchSchema = z.object({ view: z.enum(VIEWS).optional() })

// `$accountId_`: the same /accounts/:id/replies address, outside the account page's route, like the memory and voice
// pages. The account page renders no outlet, so a route nested under it would show the account page and never this one.
export const Route = createFileRoute('/accounts/$accountId_/replies')({ component: RepliesPage, validateSearch: searchSchema })

/*
 * Where the page reads from (core/replies.ts, repliesView):
 * - private.replies.list: the account's name and handle, today's reply budget and how much of it was drafted, then
 *   its replies by where they stand: `waiting` (drafts, what the operator asked for first, then the likeliest customers still fresh), `beingWritten`,
 *   and the newest 30 `posted` and `skipped`.
 */
type RepliesData = NonNullable<FunctionReturnType<typeof api.private.replies.list>>
type Reply = RepliesData['waiting'][number]
type Dropped = RepliesData['dropped'][number]

/**
 * An account's replies (DESIGN.md, Replies page), in the account's frame: the
 * drafts that wait for the operator to post by hand, what the writer has not
 * drafted yet, what the operator posted, and what the account passed on and
 * why, one tab each; beside them today's budget and
 * a thread to answer by hand.
 */
function RepliesPage() {
  const params = Route.useParams()
  const search = Route.useSearch()
  const accountId = params.accountId as Id<'accounts'>
  const data = useQuery(api.private.replies.list, { accountId })
  return (
    <AccountFrame accountId={accountId} tab="replies">
      {data === undefined && <Skeleton className="h-96 rounded-xl" />}
      {data !== undefined && data !== null && <Replies data={data} view={search.view ?? 'waiting'} />}
    </AccountFrame>
  )
}

function Replies(props: { data: RepliesData; view: RepliesView }) {
  const data = props.data
  const platform = data.account.platform
  // One status line for the page: marking posted, skipping or asking moves the card the button sat in to another tab.
  // A reply card hands focus to its neighbour itself and asks the line to take it only when no card is left.
  const statusRef = React.useRef<HTMLParagraphElement>(null)
  const [status, setStatus] = React.useState<string | null>(null)
  const onDone = (message: string, focusStatus = true) => {
    setStatus(message)
    if (focusStatus) statusRef.current?.focus()
  }
  const all = [...data.waiting, ...data.unread, ...data.beingWritten, ...data.posted, ...data.skipped]
  const counts: Record<RepliesView, number> = {
    waiting: data.waiting.length,
    unread: data.unread.length,
    heard: data.beingWritten.length,
    posted: data.posted.length,
    skipped: data.skipped.length,
    dropped: data.dropped.length,
  }
  const labels: Record<RepliesView, string> = {
    waiting: REPLY_STATUS_LABELS.draft,
    unread: REPLY_STATUS_LABELS.unread,
    heard: REPLY_STATUS_LABELS.heard,
    posted: REPLY_STATUS_LABELS.posted,
    skipped: REPLY_STATUS_LABELS.skipped,
    dropped: 'Dropped',
  }
  return (
    <>
      <p ref={statusRef} tabIndex={-1} aria-live="polite" className={cn('text-sm outline-none', { 'mb-4': status !== null })}>
        {status}
      </p>
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          <TabNav
            segmented
            label="Replies by where they stand"
            items={VIEWS.map((view) => ({
              key: view,
              label: labels[view],
              count: counts[view],
              current: view === props.view,
              link: { to: '/accounts/$accountId/replies', params: { accountId: data.account._id }, search: { view } },
            }))}
          />
          <div hidden={props.view !== 'waiting'} className="space-y-3">
            {data.waiting.length === 0 && <Empty>Nothing waits for you. The listener looks for threads to answer every hour.</Empty>}
            {data.waiting.map((reply) => (
              <ReplyEditor key={reply._id} reply={reply} place={data.account} isNew={false} onDone={onDone} />
            ))}
          </div>
          {/* Found on the web where nothing reads the whole thread: the operator pastes it, and the writer drafts (ADR 0008). */}
          <div hidden={props.view !== 'unread'} className="space-y-3">
            {data.unread.length === 0 && (
              <Empty>Nothing found on the web waits for you. The web search looks once a day where nothing else reads.</Empty>
            )}
            {data.unread.map((reply) => (
              <FoundCard key={reply._id} reply={reply} place={data.account} isNew={false} onDone={onDone} />
            ))}
          </div>
          {/* What the writer has not drafted yet: it drafts within the day's budget, so the rest waits for tomorrow's. */}
          <div hidden={props.view !== 'heard'}>
            {data.beingWritten.length === 0 && <Empty>The writer has drafted everything the listener kept.</Empty>}
            {data.beingWritten.length > 0 && (
              <Card description="The writer drafts within the day's budget; the rest waits for tomorrow's." flush>
                <CardList>
                  {data.beingWritten.map((reply) => (
                    <li key={reply._id}>
                      <ThreadQuote reply={reply} platform={platform} />
                    </li>
                  ))}
                </CardList>
              </Card>
            )}
          </div>
          <div hidden={props.view !== 'posted'}>
            {data.posted.length === 0 && <Empty>No replies posted yet.</Empty>}
            {data.posted.length > 0 && (
              <Card flush>
                <CardList>
                  {data.posted.map((reply) => (
                    <li key={reply._id}>
                      <PostedRow reply={reply} place={data.account} />
                    </li>
                  ))}
                </CardList>
              </Card>
            )}
          </div>
          <div hidden={props.view !== 'skipped'}>
            {data.skipped.length === 0 && <Empty>Nothing passed on.</Empty>}
            {data.skipped.length > 0 && (
              <Card flush>
                <CardList>
                  {data.skipped.map((reply) => (
                    <li key={reply._id}>
                      <SkippedRow reply={reply} platform={platform} onDone={onDone} />
                    </li>
                  ))}
                </CardList>
              </Card>
            )}
          </div>
          {/* What the classifier read and kept no reply for, with why: read once, listed a few days (core/dropped.ts). */}
          <div hidden={props.view !== 'dropped'}>
            {data.dropped.length === 0 && (
              <Empty>
                Nothing dropped lately. A thread the listener reads and finds no customer in shows here for a few days, with why.
              </Empty>
            )}
            {data.dropped.length > 0 && (
              <Card description="Read once and not read again. Draft a reply where the listener got it wrong." flush>
                <CardList>
                  {data.dropped.map((row) => (
                    <li key={row._id}>
                      <DroppedRow row={row} platform={platform} onDone={onDone} />
                    </li>
                  ))}
                </CardList>
              </Card>
            )}
          </div>
          <MockNote when={all.some((reply) => reply.mock)}>
            Mock listener: these threads are generated, not heard on {placeLabel(data.account)}.
          </MockNote>
        </div>
        <aside aria-label="Listening" className="space-y-4">
          <BudgetCard data={data} />
          <PasteThread
            accountId={data.account._id}
            placeName={placeLabel(data.account)}
            takesRules={data.account.platform === 'reddit'}
            open={!data.searches}
            onDone={onDone}
          />
          <p className="text-xs text-ash">
            Every reply waits for you: post it on {placeLabel(data.account)} yourself and say so here, or, on Reddit, press Post to Reddit.
          </p>
        </aside>
      </div>
    </>
  )
}

/**
 * Answer a thread the listener cannot hear: its link and the text to answer,
 * which the writer drafts a reply to. Folded where the listener searches,
 * since most threads come from it; open where nothing searches. On Reddit
 * the subreddit's rules can come with it, for when Stepradar cannot read
 * them without the app's keys.
 */
function PasteThread(props: {
  accountId: Id<'accounts'>
  placeName: string
  takesRules: boolean
  open: boolean
  onDone: (message: string) => void
}) {
  const paste = useAction(api.private.replies.pasteThread)
  const [url, setUrl] = React.useState('')
  const [text, setText] = React.useState('')
  const [rules, setRules] = React.useState('')
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await paste({ accountId: props.accountId, url, text, rules: rules.trim() === '' ? undefined : rules })
      setUrl('')
      setText('')
      setRules('')
      setState({ status: 'idle' })
      props.onDone('The writer is drafting a reply to the thread you pasted. It waits for you once written.')
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card>
      <Collapsible summary="Answer a thread you found" defaultOpen={props.open}>
        <form onSubmit={(event) => void submit(event)} className="space-y-3">
          <Field label="Link to the thread" hint={`A thread on ${props.placeName}.`}>
            <Input value={url} onChange={(event) => setUrl(event.target.value)} required />
          </Field>
          <Field label="What to answer" hint="Paste the post or comment you want to reply to.">
            <Textarea value={text} onChange={(event) => setText(event.target.value)} rows={3} required />
          </Field>
          {props.takesRules && (
            <Field
              label="The subreddit's rules"
              hint="Optional. Paste them from the subreddit's rules when Stepradar says it cannot read them."
            >
              <Textarea value={rules} onChange={(event) => setRules(event.target.value)} rows={3} />
            </Field>
          )}
          <Button type="submit" size="sm" variant="primary" busy={state.status === 'saving'}>
            Draft a reply
          </Button>
          <div aria-live="polite">{state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}</div>
        </form>
      </Collapsible>
    </Card>
  )
}

/**
 * Today's budget of drafts, as a card, and Listen now, which looks for posts
 * at once instead of at the next hourly sweep. With a budget of 0 the card
 * says replies are off; a refusal shows under the button.
 */
function BudgetCard(props: { data: RepliesData }) {
  const listenNow = useMutation(api.private.replies.listenNow)
  const searchWebNow = useMutation(api.private.replies.searchWebNow)
  const [state, setState] = React.useState<FormState | { status: 'done'; message: string }>({ status: 'idle' })
  const data = props.data
  const left = repliesLeft(data.budget, data.draftedToday)
  const start = async (ask: (args: { accountId: Id<'accounts'> }) => Promise<unknown>, done: string) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await ask({ accountId: data.account._id })
      setState({ status: 'done', message: done })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  // The web search looks on Reddit and forums only (shared `webSiteOf`).
  const searchesWeb = webSiteOf(data.account) !== null
  return (
    <Card
      title="Today"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            busy={state.status === 'saving'}
            onClick={() => void start(listenNow, 'Listening. New drafts show up under Waiting for you.')}
          >
            Listen now
          </Button>
          {searchesWeb && (
            <Button
              size="sm"
              busy={state.status === 'saving'}
              onClick={() =>
                void start(searchWebNow, 'Searching the web. What it finds shows up under Waiting for you or Waits for your paste.')
              }
            >
              Search the web
            </Button>
          )}
        </div>
      }
    >
      {data.budget === 0 ? (
        <p className="text-sm">Replies are off: the reply budget is 0. Raise it in the account's settings.</p>
      ) : (
        <>
          <p className="text-sm">
            <span className="tabular font-medium">{data.draftedToday}</span> of <span className="tabular">{data.budget}</span>{' '}
            {plural(data.budget, 'reply', 'replies')} drafted
            <span className="text-ash">
              {' · '}
              <span className="tabular">{left}</span> left
            </span>
          </p>
          <Meter value={data.draftedToday} max={data.budget} className="mt-2" />
        </>
      )}
      <div aria-live="polite" className="mt-2 empty:mt-0">
        {state.status === 'done' && <p className="text-xs text-ash">{state.message}</p>}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
    </Card>
  )
}

/** A posted reply: what it said, and when the operator posted it. */
function PostedRow(props: { reply: Reply; place: PlatformPlace }) {
  const reply = props.reply
  const url = postedItemOf(reply.posted)?.url
  const at = wentOutAt(reply)
  return (
    <div className="space-y-3">
      <ThreadQuote reply={reply} platform={props.place.platform} />
      <div>
        <p className="text-sm">{reply.text}</p>
        <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ash">
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="underline decoration-fog hover:text-ink hover:decoration-ink">
              Posted {relativeTime(at)}
            </a>
          ) : (
            <span>Posted {relativeTime(at)}, no link</span>
          )}
        </p>
      </div>
    </div>
  )
}

/**
 * A post the account passed on, with why: the writer, a rule, the sponsor
 * filter, the operator or a stale draft. Write a reply asks the writer for
 * one anyway; it waits for the operator once written.
 */
function SkippedRow(props: { reply: Reply; platform: Platform; onDone: (message: string) => void }) {
  const ask = useMutation(api.private.replies.ask)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const reply = props.reply
  const click = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await ask({ replyId: reply._id })
      setState({ status: 'idle' })
      props.onDone(`The writer is drafting a reply to ${answering(reply.thread, props.platform)}. It waits for you once written.`)
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <div className="space-y-3">
      <ThreadQuote reply={reply} platform={props.platform} />
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 text-xs text-ash">{reply.skipReason}</p>
        <Button size="sm" busy={state.status === 'saving'} onClick={() => void click()}>
          Write a reply
        </Button>
      </div>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/**
 * A found thread the classifier dropped, with why (core/dropped.ts). Draft a
 * reply asks the writer for one anyway, written first; a thread read only
 * from a search engine's snippet waits for the operator's paste instead.
 */
function DroppedRow(props: { row: Dropped; platform: Platform; onDone: (message: string) => void }) {
  const draft = useAction(api.private.replies.draftDropped)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const row = props.row
  const click = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await draft({ droppedId: row._id })
      setState({ status: 'idle' })
      props.onDone(
        row.snippet
          ? 'It waits for your paste: open the thread and paste it under Waits for your paste.'
          : `The writer is drafting a reply to ${answering(row.thread, props.platform)}. It waits for you once written.`
      )
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <div className="space-y-3">
      <ThreadQuote reply={row} platform={props.platform} />
      <div className="flex items-start gap-3">
        <p className="min-w-0 flex-1 text-xs text-ash">
          Dropped {relativeTime(row.droppedAt)}: {row.reason}
        </p>
        <Button size="sm" busy={state.status === 'saving'} onClick={() => void click()}>
          Draft a reply
        </Button>
      </div>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}
