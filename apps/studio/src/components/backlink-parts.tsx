import { api } from '@stepradar/convex/_generated/api'
import {
  BACKLINK_KIND_LABELS,
  BACKLINK_MESSAGE_LIMIT,
  budgetSpentWords,
  googlePlaceWords,
  trafficRankWords,
  writtenCold,
  type BacklinkMessagePurpose,
  type ContactRoute,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { CopyButton } from './copy-button'
import type { ItemActions } from './open-item-parts'
import { VoicePicker } from './open-switcher'
import { Button, MailButton, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'

/**
 * What a backlink shows wherever it is open (ADR 0014, decisions 3, 5 to
 * 8): on the Backlinks page (backlink-list.tsx) and in the inbox
 * (open-backlink.tsx). What Google, Tranco and the session's read said of
 * it, how to reach its site, and the parts each status shows
 * (backlink-standing.tsx): a message the writer drafts when asked, and the
 * draft itself, to change, copy or open in the operator's mail app.
 */

/** A backlink as the studio shows it (core/backlinkList.ts `backlinkRowOf`): with what it waits for, and whether it is a round-up. */
export type Backlink = FunctionReturnType<typeof api.private.backlinks.list>['backlinks'][number]
export type Voice = React.ComponentProps<typeof VoicePicker>['voices'][number]

/** What was measured and read of a backlink, in a line: its site, kind, round-up, Google's place, Tranco's rank, its date. */
export function backlinkFacts(backlink: Backlink): string[] {
  return [
    backlink.host,
    BACKLINK_KIND_LABELS[backlink.kind],
    backlink.roundUp ? 'round-up' : null,
    googlePlaceWords(backlink.google),
    trafficRankWords(backlink.trafficRank),
    backlink.updated === null ? null : `updated ${backlink.updated}`,
    backlink.earnsCommissions ? 'earns commissions' : null,
  ].filter((part) => part !== null)
}

/** Who reads the page, where the sponsor would sit, what it names, and how to reach the site. */
export function BacklinkReading(props: { backlink: Backlink; sponsorName: string }) {
  const { backlink } = props
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm text-graphite">{backlink.why}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {backlink.where !== '' && <Fact term="Would sit">{backlink.where}</Fact>}
        {backlink.namesSponsor && <Fact term={`Names ${props.sponsorName}`}>Without a link: ask for one.</Fact>}
        {backlink.competitorsNamed.length > 0 && <Fact term="Also names">{backlink.competitorsNamed.join(', ')}</Fact>}
        <Fact term={backlink.selfServe ? 'Listing' : 'Contact'}>
          <Contacts routes={backlink.contacts} selfServe={backlink.selfServe} />
        </Fact>
      </dl>
    </div>
  )
}

/** One line of what was read of a backlink: its term in ash, then what it says. */
function Fact(props: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-ash">{props.term}</dt>
      <dd className="min-w-0 text-graphite">{props.children}</dd>
    </>
  )
}

/** How to reach the site, as it publishes it: its addresses, its form and its pages about contact. */
function Contacts(props: { routes: ContactRoute[]; selfServe: boolean }) {
  if (props.selfServe) return 'Anyone can list a product here: submit yours, then mark it submitted.'
  if (props.routes.length === 0) return <span className="text-ash">None on the pages read: look for one on the page.</span>
  return (
    <ul className="flex flex-wrap gap-x-3 gap-y-0.5">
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

type RunState = { status: 'idle' } | { status: 'saving'; action: string } | { status: 'error'; message: string }

/**
 * One action at a time on a backlink, and why the last one failed. In the
 * inbox each that went through is said through `actions` (the next item
 * opens once one `leaves`); on the Backlinks page (`actions` null) the row
 * itself shows what changed.
 */
export function useBacklinkRun(actions: ItemActions | null) {
  const [state, setState] = React.useState<RunState>({ status: 'idle' })
  const run = (action: string, send: () => Promise<unknown>, message: string, leaves: boolean) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action })
    send().then(
      () => {
        setState({ status: 'idle' })
        actions?.done(message, leaves)
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return {
    run,
    busy: (action: string) => state.status === 'saving' && state.action === action,
    error: state.status === 'error' ? state.message : null,
  }
}

export type BacklinkRun = ReturnType<typeof useBacklinkRun>

/** Each message as the button and the line after it name it: "Draft a follow-up", "Drafted a follow-up to …". */
const MESSAGE_WORDS: Record<BacklinkMessagePurpose, string> = {
  first: 'a message',
  follow_up: 'a follow-up',
  ask_back: 'a message asking for it back',
  answer: 'an answer',
}

type DraftedMessage = NonNullable<Backlink['message']>

/**
 * A message of one purpose to a backlink's site: once drafted, its text to
 * change, with Copy and Open in mail app (to the first address the site
 * publishes; an answer goes in the site's own thread, so `mail` is off);
 * then the account picker and Draft, or Draft again. Past the week's budget
 * a first draft written cold waits, and says until when. Stepradar sends
 * nothing, and opening the mail app marks nothing. A new draft replaces what
 * the operator typed into the last one.
 */
export function MessagePart(props: {
  backlink: Backlink
  purpose: BacklinkMessagePurpose
  message: DraftedMessage | null
  label: string
  mail: boolean
  voices: Voice[]
  nextMessageAt: number | null
  run: BacklinkRun
}) {
  return <MessageEditor key={props.message?.draftedAt ?? 'none'} {...props} />
}

function MessageEditor(props: React.ComponentProps<typeof MessagePart>) {
  const { backlink, purpose, message } = props
  const draftMessage = useAction(api.private.backlinks.draftMessage)
  const [voiceId, setVoiceId] = React.useState(message?.accountId ?? backlink.message?.accountId ?? props.voices[0]?._id)
  const [text, setText] = React.useState(message?.text ?? '')
  const id = React.useId()
  // Drafted again, a message takes its own place in the budget, so only a first draft waits.
  const waits = writtenCold(purpose) && message === null && props.nextMessageAt !== null ? props.nextMessageAt : null
  const draft = () => {
    if (voiceId === undefined) return
    const send = () => draftMessage({ backlinkId: backlink._id, accountId: voiceId, purpose })
    props.run.run(purpose, send, `Drafted ${MESSAGE_WORDS[purpose]} to ${backlink.host}.`, false)
  }
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {props.voices.length > 0 && <VoicePicker voices={props.voices} value={voiceId} onChange={setVoiceId} />}
      <Button
        size="sm"
        variant={message === null ? 'primary' : 'outline'}
        busy={props.run.busy(purpose)}
        disabled={voiceId === undefined || waits !== null}
        onClick={draft}
      >
        {message === null ? `Draft ${MESSAGE_WORDS[purpose]}` : 'Draft again'}
      </Button>
    </div>
  )
  if (message === null)
    return (
      <div className="flex flex-col gap-1.5">
        {controls}
        {waits !== null && <p className="text-xs text-ash">{budgetSpentWords(waits)}</p>}
      </div>
    )
  const address = props.mail ? backlink.contacts.find((route) => route.kind === 'email') : undefined
  const mailto =
    address?.kind === 'email'
      ? `mailto:${address.address}?subject=${encodeURIComponent(`About “${backlink.title}”`)}&body=${encodeURIComponent(text)}`
      : null
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium">
        {props.label}
      </label>
      <Textarea
        id={id}
        value={text}
        rows={6}
        maxLength={BACKLINK_MESSAGE_LIMIT * 2}
        className="bg-paper [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton text={text} what={`your message to ${backlink.host}`} />
          {mailto !== null && <MailButton href={mailto}>Open in mail app</MailButton>}
        </div>
        {controls}
      </div>
    </div>
  )
}
