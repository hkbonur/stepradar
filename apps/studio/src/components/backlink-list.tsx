import { api } from '@stepradar/convex/_generated/api'
import {
  BACKLINK_KIND_LABELS,
  BACKLINK_MESSAGE_LIMIT,
  googlePlaceWords,
  passWords,
  trafficRankWords,
  type ContactRoute,
  type ContactWay,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { CopyButton } from './copy-button'
import { VoicePicker } from './open-switcher'
import { Alert, Button, Card, Collapsible, Empty, ErrorLine, Skeleton, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/**
 * The backlinks a pass kept (ADR 0014, decisions 3, 5 to 8): Find
 * backlinks and how the last pass went, then each backlink with what Google,
 * Tranco and the session's read said of it, how to reach its site, and the
 * message the writer drafts when asked, for the operator to send themselves.
 */

/** The clock steps every half minute: a pass waits on the extension, then reads for a few minutes. */
const CLOCK_MS = 30_000

type View = FunctionReturnType<typeof api.private.backlinks.list>
type Backlink = View['backlinks'][number]
type Voice = View['voices'][number]

type RowState = { status: 'idle' } | { status: 'saving'; action: string } | { status: 'error'; message: string }

export function BacklinksCard(props: { sponsorName: string }) {
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.backlinks.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  if (view === undefined) return <Skeleton className="h-40" />
  const fresh = view.backlinks.filter((backlink) => backlink.status.kind === 'new')
  const contacted = view.backlinks.filter((backlink) => backlink.status.kind === 'contacted')
  const closed = view.backlinks.filter((backlink) => backlink.status.kind === 'let_go' || backlink.status.kind === 'said_no')
  return (
    <Card
      title="Backlinks"
      count={fresh.length}
      description="Pages whose readers may need your product, best placed on Google first. Write to each site once, from your own mailbox."
      actions={<FindButton view={view} />}
      flush
    >
      <PassLine view={view} />
      {view.backlinks.length === 0 ? (
        <div className="card-x pb-4">
          <Empty>No backlinks yet. Find backlinks searches Google, signed out, for your backlink searches and reads what it finds.</Empty>
        </div>
      ) : (
        <>
          <BacklinkRows
            rows={[...fresh, ...contacted]}
            voices={view.voices}
            sponsorName={props.sponsorName}
            nextMessageAt={view.nextMessageAt}
          />
          {closed.length > 0 && (
            <div className="card-x border-t border-mist py-3">
              <Collapsible summary="Let go and said no" count={closed.length}>
                <BacklinkRows rows={closed} voices={view.voices} sponsorName={props.sponsorName} nextMessageAt={view.nextMessageAt} />
              </Collapsible>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

/** Find backlinks: a pass now. Not while one waits on Google or reads pages, nor before any backlink search is saved. */
function FindButton(props: { view: View }) {
  const find = useMutation(api.private.backlinks.find)
  const [state, setState] = React.useState<RowState>({ status: 'idle' })
  const run = () => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action: 'find' })
    find({}).then(
      () => setState({ status: 'idle' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'saving' || props.view.busy}
        disabled={props.view.searches === 0}
        onClick={run}
      >
        Find backlinks
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/** How the last pass stands, in a line; a failed one is red until a pass reads again. */
function PassLine(props: { view: View }) {
  const { pass } = props.view
  const line = (text: string) => <p className="card-x py-3 text-xs text-ash">{text}</p>
  switch (pass.kind) {
    case 'none':
      return line('No backlink pass yet.')
    case 'waiting':
      return line(
        pass.claimed
          ? 'The extension is searching Google in an incognito window.'
          : 'Waiting for the extension to search Google: Chrome must be open with Stepradar’s extension.'
      )
    case 'reading':
      return line(`Reading the pages Google found, since ${formatDateTime(pass.startedAt)}.`)
    case 'stopped':
      return line('The last pass stopped before it finished. Find backlinks to run another.')
    case 'read':
      return line(`${passWords(pass)} ${relativeTime(pass.at)}.`)
    case 'failed':
      return (
        <div className="card-x py-3">
          <Alert tone="danger" title="The last backlink pass failed">
            {pass.error}
          </Alert>
        </div>
      )
  }
}

function BacklinkRows(props: { rows: Backlink[]; voices: Voice[]; sponsorName: string; nextMessageAt: number | null }) {
  return (
    <ul className="divide-y divide-mist">
      {props.rows.map((backlink) => (
        <BacklinkRow key={backlink._id} backlink={backlink} {...props} />
      ))}
    </ul>
  )
}

function BacklinkRow(props: { backlink: Backlink; voices: Voice[]; sponsorName: string; nextMessageAt: number | null }) {
  const { backlink } = props
  const contacted = useMutation(api.private.backlinks.contacted)
  const letGo = useMutation(api.private.backlinks.letGo)
  const saidNo = useMutation(api.private.backlinks.saidNo)
  const draftMessage = useAction(api.private.backlinks.draftMessage)
  const [voiceId, setVoiceId] = React.useState(props.voices[0]?._id)
  const [state, setState] = React.useState<RowState>({ status: 'idle' })
  const run = (action: string, send: () => Promise<unknown>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action })
    send().then(
      () => setState({ status: 'idle' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  const busy = (action: string) => state.status === 'saving' && state.action === action
  const mark = (way: ContactWay) => run(way, () => contacted({ backlinkId: backlink._id, way }))
  const { status } = backlink
  return (
    <li className="card-x flex flex-col gap-2 py-4">
      <div className="flex flex-col gap-0.5">
        <a href={backlink.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-ink hover:underline">
          {backlink.title}
          <ArrowSquareOutIcon aria-hidden size={12} className="ml-1 inline" />
        </a>
        <p className="text-xs text-ash">
          {[
            backlink.host,
            BACKLINK_KIND_LABELS[backlink.kind],
            googlePlaceWords(backlink.google),
            trafficRankWords(backlink.trafficRank),
            backlink.updated === null ? null : `updated ${backlink.updated}`,
            backlink.earnsCommissions ? 'earns commissions' : null,
          ]
            .filter((part) => part !== null)
            .join(' · ')}
        </p>
      </div>
      <p className="text-sm text-graphite">{backlink.why}</p>
      {backlink.where !== '' && <p className="text-xs text-graphite">Would sit: {backlink.where}</p>}
      {backlink.namesSponsor && <p className="text-xs text-graphite">Names {props.sponsorName} without a link: ask for one.</p>}
      {backlink.competitorsNamed.length > 0 && <p className="text-xs text-ash">Names {backlink.competitorsNamed.join(', ')}</p>}
      <Contacts routes={backlink.contacts} selfServe={backlink.selfServe} />
      {backlink.message !== undefined && (
        <MessageDraft key={backlink.message.draftedAt} text={backlink.message.text} host={backlink.host} />
      )}
      {status.kind === 'new' && (
        <div className="flex flex-wrap items-center gap-2">
          {backlink.selfServe ? (
            <Button size="sm" variant="primary" busy={busy('submitted')} onClick={() => mark('submitted')}>
              Submitted
            </Button>
          ) : (
            <>
              {props.voices.length > 0 && <VoicePicker voices={props.voices} value={voiceId} onChange={setVoiceId} />}
              <Button
                size="sm"
                busy={busy('draft')}
                disabled={voiceId === undefined}
                onClick={() => {
                  if (voiceId !== undefined) run('draft', () => draftMessage({ backlinkId: backlink._id, accountId: voiceId }))
                }}
              >
                {backlink.message === undefined ? 'Draft a message' : 'Draft again'}
              </Button>
              <Button size="sm" variant="primary" busy={busy('email')} onClick={() => mark('email')}>
                Emailed
              </Button>
              <Button size="sm" variant="outline" busy={busy('form')} onClick={() => mark('form')}>
                Sent through their form
              </Button>
            </>
          )}
          <Button size="sm" variant="ghost" busy={busy('let_go')} onClick={() => run('let_go', () => letGo({ backlinkId: backlink._id }))}>
            Let go
          </Button>
        </div>
      )}
      {status.kind === 'contacted' && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-ash">
            {status.contacted.way === 'submitted' ? 'Submitted' : status.contacted.way === 'email' ? 'Emailed' : 'Sent through their form'}{' '}
            {relativeTime(status.contacted.at)}.
          </p>
          <Button
            size="sm"
            variant="outline"
            busy={busy('said_no')}
            onClick={() => run('said_no', () => saidNo({ backlinkId: backlink._id }))}
          >
            They said no
          </Button>
          <Button size="sm" variant="ghost" busy={busy('let_go')} onClick={() => run('let_go', () => letGo({ backlinkId: backlink._id }))}>
            Let go
          </Button>
        </div>
      )}
      {status.kind === 'said_no' && (
        <p className="text-xs text-ash">They said no {relativeTime(status.at)}: the site is never kept again.</p>
      )}
      {status.kind === 'let_go' && <p className="text-xs text-ash">Let go {relativeTime(status.at)}.</p>}
      {status.kind === 'new' && !backlink.selfServe && props.nextMessageAt !== null && (
        <p className="text-xs text-ash">
          Five messages were drafted this week: the next can be drafted {formatDateTime(props.nextMessageAt)}.
        </p>
      )}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </li>
  )
}

/** How to reach the site, as it publishes it: its addresses, its form and its pages about contact. */
function Contacts(props: { routes: ContactRoute[]; selfServe: boolean }) {
  if (props.selfServe) return <p className="text-xs text-graphite">Anyone can list a product here: submit yours, then mark it submitted.</p>
  if (props.routes.length === 0)
    return <p className="text-xs text-ash">The site publishes no contact on the pages read: look for one on the page.</p>
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
      {props.routes.map((route) => (
        <li key={route.kind === 'email' ? route.address : `${route.kind} ${route.url}`}>
          {route.kind === 'email' ? (
            <a href={`mailto:${route.address}`} className="font-mono text-ink hover:underline">
              {route.address}
            </a>
          ) : (
            <a href={route.url} target="_blank" rel="noreferrer" className="text-ink hover:underline">
              {route.kind === 'form' ? 'Contact form' : route.label}
              <ArrowSquareOutIcon aria-hidden size={11} className="ml-0.5 inline" />
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}

/** The drafted message, for the operator to change, copy and send from their own mailbox; Stepradar sends nothing. */
function MessageDraft(props: { text: string; host: string }) {
  const [text, setText] = React.useState(props.text)
  const id = React.useId()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium">
        Message to {props.host}, to send yourself
      </label>
      <Textarea
        id={id}
        value={text}
        rows={6}
        maxLength={BACKLINK_MESSAGE_LIMIT * 2}
        className="bg-paper [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
        onChange={(event) => setText(event.target.value)}
      />
      <CopyButton text={text} what={`your message to ${props.host}`} />
    </div>
  )
}
