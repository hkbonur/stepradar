import { api } from '@stepradar/convex/_generated/api'
import {
  PROSPECT_MESSAGES_PER_WEEK,
  budgetSpentWords,
  contactWords,
  googlePlaceWords,
  segmentLanguageName,
  type ProspectContactWay,
  type ProspectHeardKind,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { MessageDraft, useCardRun, type CardRun } from './outreach-parts'
import { MetaLine, OpenTitle, Said, type ItemActions } from './open-item-parts'
import { Button, Collapsible, ErrorLine } from './ui'
import { relativeTime } from '@/lib/format'

/**
 * One prospect open (ADR 0020, decisions 5 to 8; ADR 0021, decisions 5 and
 * 6), on the Prospects page and in the inbox: the organization, why it may
 * need the product with the evidence quoted from its page, the approach,
 * who to write to as its site publishes them and why them, and the one
 * email the writer drafts when asked, for the operator to send from their
 * own mailbox. A prospect kept before ADR 0021 has no evidence, approach or
 * people to show. The box's foot holds what they do next; in the inbox Let
 * go waits for Undo.
 */

export type Prospect = FunctionReturnType<typeof api.private.prospects.list>['prospects'][number]

type Segment = { who: string; language: string } | null
type CardProps = { prospect: Prospect; segment: Segment; nextMessageAt: number | null; actions: ItemActions }

const CONTACT_WORDS: Record<ProspectContactWay, string> = { email: 'Emailed', form: 'Sent through their form' }

/** What the operator heard from a prospect they wrote to, as its button and its status line say it. */
const HEARD_WORDS: Record<ProspectHeardKind, string> = { wrote_back: 'They wrote back', signed_up: 'They signed up' }

/** A prospect's row under its name: its site and its segment. */
export function prospectRowMeta(prospect: Prospect, segment: Segment): string {
  return [prospect.host, segment?.who ?? null].filter((part) => part !== null).join(' · ')
}

/**
 * One prospect open: where it was found, its name as the heading, why it may
 * need the product and who to write to, its box with the email and what to
 * do. Its steps are said through `actions`: in the inbox Let go waits for Undo.
 */
export function ProspectDetail(props: CardProps & { titleId: string }) {
  const { prospect } = props
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine parts={[`Found ${relativeTime(prospect.foundAt)}`]} href={prospect.url} site={prospect.host} />
        <OpenTitle id={props.titleId}>{prospect.name}</OpenTitle>
      </div>
      <ProspectCard {...props} />
    </>
  )
}

function ProspectCard(props: CardProps) {
  const run = useCardRun(props.actions)
  const { prospect, segment } = props
  // The first of a prospect's people is its contact (core/prospects.ts, contactFrom).
  const [first, ...others] = prospect.people ?? []
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <p className="max-w-[65ch] text-sm leading-relaxed text-graphite">{prospect.why}</p>
        {prospect.evidence !== undefined && <Said who="On their page:">“{prospect.evidence}”</Said>}
        {prospect.approach !== undefined && <Said who="Approach:">{prospect.approach}</Said>}
        <p className="text-[13px] text-ash">
          Write to <Contact contact={prospect.contact} />
          {first !== undefined && <>. {first.why}</>}
        </p>
        <OtherPeople people={others} />
        <Collapsible summary="Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pb-1 pl-5 text-[13px]">
            {segment !== null && (
              <>
                <dt className="text-ash">Segment</dt>
                <dd className="min-w-0 text-graphite">
                  {segment.who} · written in {segmentLanguageName(segment.language)}
                </dd>
              </>
            )}
            <dt className="text-ash">Found</dt>
            <dd className="min-w-0 text-graphite">
              {googlePlaceWords(prospect.google)} · fit {prospect.fit.toFixed(1)}
            </dd>
            <dt className="text-ash">What it does</dt>
            <dd className="min-w-0 text-graphite">{prospect.does}</dd>
          </dl>
        </Collapsible>
      </div>
      <article className="surface overflow-hidden has-[:is(textarea,input):focus]:border-accent has-[:is(textarea,input):focus]:ring-2 has-[:is(textarea,input):focus]:ring-accent/20">
        <div className="flex flex-col gap-3 px-4 py-3 empty:hidden">
          <StatusContent prospect={prospect} />
        </div>
        <ActionBand {...props} run={run} />
      </article>
    </div>
  )
}

/** Who to write to, as the site publishes it, with the page it was found on; a named person's address is said to be one. */
function Contact(props: { contact: Prospect['contact'] }) {
  const { contact } = props
  if (contact.kind === 'form')
    return (
      <a href={contact.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
        their contact form
        <ArrowSquareOutIcon aria-hidden size={11} className="ml-0.5 inline" />
      </a>
    )
  return (
    <span>
      <span className="text-graphite">{contactWords(contact)}</span>, found on{' '}
      <a href={contact.foundOn} target="_blank" rel="noreferrer" className="text-accent hover:underline">
        {pageWords(contact.foundOn)}
      </a>
    </span>
  )
}

/** The people a prospect's site publishes beside its contact, each with why them, folded: the operator may write to one of them instead. */
function OtherPeople(props: { people: NonNullable<Prospect['people']> }) {
  if (props.people.length === 0) return null
  return (
    <Collapsible summary="Others their site names" count={props.people.length}>
      <ul className="flex flex-col gap-2 pb-1 pl-5 text-[13px]">
        {props.people.map((person) => (
          <li key={person.address}>
            <p className="text-graphite">
              {person.name}, {person.role} ({person.address}), found on{' '}
              <a href={person.foundOn} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                {pageWords(person.foundOn)}
              </a>
            </p>
            <p className="text-ash">{person.why}</p>
          </li>
        ))}
      </ul>
    </Collapsible>
  )
}

/** A page as a short link text: its host, and its path unless it is the home page. */
function pageWords(url: string): string {
  const page = new URL(url)
  return page.pathname === '/' ? page.host : `${page.host}${page.pathname}`
}

function StatusContent(props: { prospect: Prospect }) {
  const { prospect } = props
  const { status } = prospect
  switch (status.kind) {
    case 'new':
      if (prospect.message === undefined) return null
      return (
        <MessageDraft
          message={prospect.message}
          flush
          label={`Email to ${prospect.name}, to send yourself`}
          to={prospect.contact.kind === 'form' ? null : prospect.contact.address}
          what={prospect.name}
          fallbackSubject={prospect.name}
        />
      )
    case 'contacted':
      return (
        <p className="text-xs text-ash">
          {CONTACT_WORDS[status.way]} {relativeTime(status.at)}.{' '}
          {status.heard === undefined ? (
            'Mark what you hear back, so its segment shows what answers.'
          ) : (
            <span className="font-medium text-field-green-deep">
              {HEARD_WORDS[status.heard.kind]} {relativeTime(status.heard.at)}.
            </span>
          )}{' '}
          They are not written to again for a year.
        </p>
      )
    case 'said_no':
      return <p className="text-xs text-ash">They said no {relativeTime(status.at)}: the site is never kept again.</p>
    case 'let_go':
      return <p className="text-xs text-ash">Let go {relativeTime(status.at)}.</p>
  }
}

function ActionBand(props: CardProps & { run: CardRun }) {
  const { status } = props.prospect
  if (status.kind === 'let_go' || status.kind === 'said_no') return null
  return (
    <footer className="flex flex-col gap-1.5 border-t border-paper-warm px-3 py-2.5 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        {status.kind === 'new' ? <NewActions {...props} /> : <HeardActions {...props} heard={status.heard?.kind} />}
        <span className="ml-auto">
          <LetGoButton {...props} />
        </span>
      </div>
      {props.run.error !== null && <ErrorLine>{props.run.error}</ErrorLine>}
    </footer>
  )
}

/** A new prospect: draft the one email, then say how it went out. Past the week's budget a first draft waits, and says until when. */
function NewActions(props: CardProps & { run: CardRun }) {
  const { prospect, run } = props
  const draftMessage = useAction(api.private.prospects.draftMessage)
  const contacted = useMutation(api.private.prospects.contacted)
  const drafted = prospect.message !== undefined
  const waits = !drafted && props.nextMessageAt !== null ? props.nextMessageAt : null
  const mark = (way: ProspectContactWay) =>
    run.run(way, () => contacted({ prospectId: prospect._id, way }), `${CONTACT_WORDS[way]}: ${prospect.name}.`, true)
  return (
    <>
      <Button
        size="sm"
        variant={drafted ? 'outline' : 'primary'}
        busy={run.busy('draft')}
        disabled={waits !== null}
        onClick={() => run.run('draft', () => draftMessage({ prospectId: prospect._id }), `Drafted an email to ${prospect.name}.`, false)}
      >
        {drafted ? 'Draft again' : 'Draft an email'}
      </Button>
      {waits !== null && <span className="text-xs text-ash">{budgetSpentWords(waits, PROSPECT_MESSAGES_PER_WEEK)}</span>}
      {drafted && (
        <Button
          size="sm"
          variant={prospect.contact.kind === 'form' ? 'outline' : 'primary'}
          busy={run.busy('email')}
          onClick={() => mark('email')}
        >
          Emailed
        </Button>
      )}
      {drafted && (
        <Button size="sm" variant="outline" busy={run.busy('form')} onClick={() => mark('form')}>
          Sent through their form
        </Button>
      )}
    </>
  )
}

/**
 * A prospect written to: what the operator heard since (ADR 0022, decision
 * 4). It wrote back, then it signed up, each marked once and counted in its
 * segment's results; or it said no. A mark made by mistake is taken back.
 */
function HeardActions(props: CardProps & { run: CardRun; heard: ProspectHeardKind | undefined }) {
  const heard = useMutation(api.private.prospects.heard)
  const { prospect, run } = props
  const mark = (kind: ProspectHeardKind | null, said: string) =>
    run.run(kind ?? 'unheard', () => heard({ prospectId: prospect._id, heard: kind }), said, false)
  return (
    <>
      {props.heard === undefined && (
        <Button
          size="sm"
          variant="primary"
          busy={run.busy('wrote_back')}
          onClick={() => mark('wrote_back', `${prospect.name} wrote back.`)}
        >
          {HEARD_WORDS.wrote_back}
        </Button>
      )}
      {props.heard !== 'signed_up' && (
        <Button size="sm" variant="outline" busy={run.busy('signed_up')} onClick={() => mark('signed_up', `${prospect.name} signed up.`)}>
          {HEARD_WORDS.signed_up}
        </Button>
      )}
      {props.heard === undefined ? (
        <SaidNoButton {...props} />
      ) : (
        <Button size="sm" variant="ghost" busy={run.busy('unheard')} onClick={() => mark(null, `Took that back for ${prospect.name}.`)}>
          Not after all
        </Button>
      )}
    </>
  )
}

/** They wrote back no, or asked not to be written to: the site is closed for good, for backlinks too. */
function SaidNoButton(props: CardProps & { run: CardRun }) {
  const saidNo = useMutation(api.private.prospects.saidNo)
  const { prospect } = props
  return (
    <Button
      size="sm"
      variant="outline"
      busy={props.run.busy('said_no')}
      onClick={() => props.run.run('said_no', () => saidNo({ prospectId: prospect._id }), `${prospect.name} said no.`, true)}
    >
      They said no
    </Button>
  )
}

function LetGoButton(props: CardProps & { run: CardRun }) {
  const letGo = useMutation(api.private.prospects.letGo)
  const { prospect } = props
  const release = () => {
    const send = () => letGo({ prospectId: prospect._id })
    props.actions.later(`Let ${prospect.name} go.`, send)
  }
  return (
    <Button size="sm" variant="ghost" busy={props.run.busy('let_go')} onClick={release}>
      Let go
    </Button>
  )
}
