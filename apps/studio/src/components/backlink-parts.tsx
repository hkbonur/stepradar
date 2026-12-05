import { api } from '@stepradar/convex/_generated/api'
import {
  BACKLINK_KIND_LABELS,
  BACKLINK_MESSAGE_LIMIT,
  BACKLINK_SUBJECT_LIMIT,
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
import { Button, Input, MailButton, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'

/**
 * What a backlink shows wherever it is open (ADR 0014, decisions 3, 5 to
 * 8): on the Backlinks page (backlink-list.tsx) and in the inbox
 * (open-backlink.tsx). What Google, Tranco and the session's read said of
 * it, how to reach its site, and the parts each status's card shows
 * (backlink-card.tsx): the button that asks the writer for a message, and
 * the draft itself, to change, copy or open in the operator's mail app.
 */

/** A backlink as the studio shows it (core/backlinkList.ts `backlinkRowOf`): with what it waits for, and whether it is a round-up. */
export type Backlink = FunctionReturnType<typeof api.private.backlinks.list>['backlinks'][number]

/** What was measured and read of a backlink, in a line: its kind, Google's place, Tranco's rank, its date, its owner. */
export function backlinkFacts(backlink: Backlink): string[] {
  return [
    BACKLINK_KIND_LABELS[backlink.kind],
    googlePlaceWords(backlink.google),
    trafficRankWords(backlink.trafficRank),
    backlink.updated === null ? null : `updated ${backlink.updated}`,
    backlink.earnsCommissions ? 'earns commissions' : null,
    backlink.independent === true ? 'independent site' : null,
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
 * The button that asks the writer for a message of this purpose, written as
 * the operator (ADR 0016), in the card's action band: Draft, or Draft again
 * once one is drafted. Past the week's budget a first draft written cold
 * waits, and says until when.
 */
export function DraftButton(props: {
  backlink: Backlink
  purpose: BacklinkMessagePurpose
  drafted: boolean
  nextMessageAt: number | null
  run: BacklinkRun
}) {
  const { backlink, purpose } = props
  const draftMessage = useAction(api.private.backlinks.draftMessage)
  // Drafted again, a message takes its own place in the budget, so only a first draft waits.
  const waits = writtenCold(purpose) && !props.drafted && props.nextMessageAt !== null ? props.nextMessageAt : null
  const draft = () => {
    const send = () => draftMessage({ backlinkId: backlink._id, purpose })
    props.run.run(purpose, send, `Drafted ${MESSAGE_WORDS[purpose]} to ${backlink.host}.`, false)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        variant={props.drafted ? 'outline' : 'primary'}
        busy={props.run.busy(purpose)}
        disabled={waits !== null}
        onClick={draft}
      >
        {props.drafted ? 'Draft again' : `Draft ${MESSAGE_WORDS[purpose]}`}
      </Button>
      {waits !== null && <span className="text-xs text-ash">{budgetSpentWords(waits)}</span>}
    </div>
  )
}

/**
 * A drafted message, to change, copy, or open in the operator's mail app
 * (to the first address the site publishes; an answer goes in the site's
 * own thread, so `mail` is off). One that starts a thread has its subject
 * line, to change and copy too (ADR 0016). Stepradar sends nothing, and
 * opening the mail app marks nothing. A new draft replaces what the
 * operator typed into the last one.
 */
export function MessageText(props: { message: DraftedMessage; label: string; mail: boolean; backlink: Backlink }) {
  const { backlink } = props
  const address = props.mail ? backlink.contacts.find((route) => route.kind === 'email') : undefined
  return (
    <MessageDraft
      message={props.message}
      label={props.label}
      to={address?.kind === 'email' ? address.address : null}
      what={backlink.host}
      fallbackSubject={`About “${backlink.title}”`}
    />
  )
}

/**
 * A drafted email to change, copy, or open in the operator's mail app
 * addressed `to` (null: no mail link), with its subject where it has one.
 * Shared by backlinks and prospects (ADR 0020); a new draft replaces what
 * the operator typed into the last one.
 */
export function MessageDraft(props: {
  message: { text: string; subject?: string; draftedAt: number }
  label: string
  to: string | null
  what: string
  fallbackSubject: string
}) {
  return <MessageEditor key={props.message.draftedAt} {...props} />
}

function MessageEditor(props: React.ComponentProps<typeof MessageDraft>) {
  const [text, setText] = React.useState(props.message.text)
  const [subject, setSubject] = React.useState(props.message.subject ?? null)
  const id = React.useId()
  const mailto =
    props.to === null
      ? null
      : `mailto:${props.to}?subject=${encodeURIComponent(subject ?? props.fallbackSubject)}&body=${encodeURIComponent(text)}`
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium">
          {props.label}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton size="sm" text={text} what={`your message to ${props.what}`} />
          {mailto !== null && <MailButton href={mailto}>Open in mail app</MailButton>}
        </div>
      </div>
      {subject !== null && (
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-subject`} className="shrink-0 text-xs text-ash">
            Subject
          </label>
          <Input
            id={`${id}-subject`}
            value={subject}
            maxLength={BACKLINK_SUBJECT_LIMIT * 2}
            className="h-8 flex-1 bg-paper text-[13px]"
            onChange={(event) => setSubject(event.target.value)}
          />
          <CopyButton size="sm" text={subject} what="the subject" />
        </div>
      )}
      <Textarea
        id={id}
        value={text}
        rows={8}
        maxLength={BACKLINK_MESSAGE_LIMIT * 2}
        className="bg-paper [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  )
}
