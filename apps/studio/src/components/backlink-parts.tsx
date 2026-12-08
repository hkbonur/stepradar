import { api } from '@stepradar/convex/_generated/api'
import {
  BACKLINK_KIND_LABELS,
  budgetSpentWords,
  googlePlaceWords,
  trafficRankWords,
  writtenCold,
  type BacklinkMessagePurpose,
  type BacklinkStatusKind,
  type ContactRoute,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { MessageDraft, type CardRun } from './outreach-parts'
import { Button, Collapsible } from './ui'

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

/** The Backlinks page's tab a backlink sits under: its status, or let go and said no together. */
export function backlinkTab(status: BacklinkStatusKind) {
  return status === 'let_go' || status === 'said_no' ? 'closed' : status
}

/** What was measured and read of a backlink, in a line: its kind, Google's place, Tranco's rank, its date, its owner. */
function backlinkFacts(backlink: Backlink): string[] {
  return [
    BACKLINK_KIND_LABELS[backlink.kind],
    googlePlaceWords(backlink.google),
    trafficRankWords(backlink.trafficRank),
    backlink.updated === null ? null : `updated ${backlink.updated}`,
    backlink.earnsCommissions ? 'earns commissions' : null,
    backlink.independent === true ? 'independent site' : null,
  ].filter((part) => part !== null)
}

/** Who reads the page, in a line, and why a page the operator added is a long shot; then folded what was measured, where the sponsor would sit, what it names, and how to reach the site. */
export function BacklinkReading(props: { backlink: Backlink; sponsorName: string }) {
  const { backlink } = props
  return (
    <div className="flex flex-col gap-1">
      <p className="max-w-[65ch] text-sm leading-relaxed text-graphite">{backlink.why}</p>
      {backlink.warning !== undefined && <p className="text-[13px] font-medium text-alert-amber-deep">A long shot: {backlink.warning}</p>}
      <Collapsible summary="Details">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pb-1 pl-5 text-[13px]">
          <Fact term="Measured">{backlinkFacts(backlink).join(' · ')}</Fact>
          {backlink.where !== '' && <Fact term="Would sit">{backlink.where}</Fact>}
          {backlink.namesSponsor && <Fact term={`Names ${props.sponsorName}`}>Without a link: ask for one.</Fact>}
          {backlink.competitorsNamed.length > 0 && <Fact term="Also names">{backlink.competitorsNamed.join(', ')}</Fact>}
          <Fact term={backlink.selfServe ? 'Listing' : 'Contact'}>
            <Contacts routes={backlink.contacts} selfServe={backlink.selfServe} />
          </Fact>
        </dl>
      </Collapsible>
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
            <a href={`mailto:${route.address}`} className="text-accent hover:underline">
              {route.address}
            </a>
          ) : (
            <a href={route.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              {route.kind === 'form' ? 'Contact form' : route.label}
              <ArrowSquareOutIcon aria-hidden size={11} className="ml-0.5 inline" />
            </a>
          )}
        </li>
      ))}
    </ul>
  )
}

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
  run: CardRun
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
export function MessageText(props: { message: DraftedMessage; label: string; mail: boolean; backlink: Backlink; flush?: boolean }) {
  const { backlink } = props
  const address = props.mail ? backlink.contacts.find((route) => route.kind === 'email') : undefined
  return (
    <MessageDraft
      message={props.message}
      flush={props.flush}
      label={props.label}
      to={address?.kind === 'email' ? address.address : null}
      what={backlink.host}
      fallbackSubject={`About “${backlink.title}”`}
    />
  )
}
