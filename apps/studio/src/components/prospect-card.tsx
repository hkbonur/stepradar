import { api } from '@stepradar/convex/_generated/api'
import {
  PROSPECT_MESSAGES_PER_WEEK,
  SEGMENT_LANGUAGES,
  budgetSpentWords,
  contactWords,
  googlePlaceWords,
  isSegmentLanguage,
  type ProspectContactWay,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { MessageDraft, useBacklinkRun, type BacklinkRun } from './backlink-parts'
import type { ItemActions } from './open-item-parts'
import { Button, ErrorLine } from './ui'
import { relativeTime } from '@/lib/format'

/**
 * One prospect as a card (ADR 0020, decisions 5 to 8), on the Prospects page
 * and in the inbox: the organization, why it may need the product, who to
 * write to as its site publishes it, and the one email the writer drafts
 * when asked, for the operator to send from their own mailbox. The band at
 * its foot holds what they do next; in the inbox Let go waits for Undo.
 */

export type Prospect = FunctionReturnType<typeof api.private.prospects.list>['prospects'][number]

type Segment = { who: string; language: string } | null
type CardProps = { prospect: Prospect; segment: Segment; nextMessageAt: number | null; actions: ItemActions | null }

const CONTACT_WORDS: Record<ProspectContactWay, string> = { email: 'Emailed', form: 'Sent through their form' }

/** What was read of a prospect, in a line: its segment, its language, Google's place and its fit. */
export function prospectFacts(prospect: Prospect, segment: Segment): string[] {
  const language = segment !== null && isSegmentLanguage(segment.language) ? SEGMENT_LANGUAGES[segment.language] : null
  return [
    segment?.who ?? null,
    language === null ? null : `written in ${language}`,
    googlePlaceWords(prospect.google),
    `fit ${prospect.fit.toFixed(1)}`,
  ].filter((part) => part !== null)
}

/** Which organization a card is: its name, its page as a link out, and what was read of it. */
export function ProspectHeading(props: { prospect: Prospect; segment: Segment }) {
  const { prospect } = props
  return (
    <div className="flex flex-col gap-0.5">
      <h3 className="text-title text-ink">{prospect.name}</h3>
      <a
        href={prospect.url}
        target="_blank"
        rel="noreferrer"
        className="w-fit text-[13px] text-graphite underline decoration-fog underline-offset-2 hover:text-ink hover:decoration-ink"
      >
        {prospect.host}: {prospect.title}
        <ArrowSquareOutIcon aria-hidden size={12} className="ml-1 inline" />
      </a>
      <p className="text-xs text-ash">{prospectFacts(prospect, props.segment).join(' · ')}</p>
    </div>
  )
}

export function ProspectCard(props: CardProps & { children: React.ReactNode }) {
  const run = useBacklinkRun(props.actions)
  const { prospect } = props
  return (
    <article className="surface overflow-hidden">
      <div className="card-x flex flex-col gap-4 py-4">
        {props.children}
        <div className="flex flex-col gap-1">
          <p className="text-sm text-graphite">{prospect.why}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
            <dt className="text-ash">Does</dt>
            <dd className="min-w-0 text-graphite">{prospect.does}</dd>
            <dt className="text-ash">Write to</dt>
            <dd className="min-w-0 text-graphite">
              <Contact contact={prospect.contact} />
            </dd>
          </dl>
        </div>
        <StatusContent prospect={prospect} />
      </div>
      <ActionBand {...props} run={run} />
    </article>
  )
}

/** Who to write to, as the site publishes it, with the page it was found on; a named person's address is said to be one. */
function Contact(props: { contact: Prospect['contact'] }) {
  const { contact } = props
  if (contact.kind === 'form')
    return (
      <a href={contact.url} target="_blank" rel="noreferrer" className="text-ink hover:underline">
        Their contact form
        <ArrowSquareOutIcon aria-hidden size={11} className="ml-0.5 inline" />
      </a>
    )
  return (
    <span>
      {contactWords(contact)}, found on{' '}
      <a href={contact.foundOn} target="_blank" rel="noreferrer" className="text-ink hover:underline">
        {pageWords(contact.foundOn)}
      </a>
    </span>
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
          label={`Email to ${prospect.name}, to send yourself`}
          to={prospect.contact.kind === 'form' ? null : prospect.contact.address}
          what={prospect.name}
          fallbackSubject={prospect.name}
        />
      )
    case 'contacted':
      return (
        <p className="text-xs text-ash">
          {CONTACT_WORDS[status.way]} {relativeTime(status.at)}. They are not written to again for a year.
        </p>
      )
    case 'said_no':
      return <p className="text-xs text-ash">They said no {relativeTime(status.at)}: the site is never kept again.</p>
    case 'let_go':
      return <p className="text-xs text-ash">Let go {relativeTime(status.at)}.</p>
  }
}

function ActionBand(props: CardProps & { run: BacklinkRun }) {
  const { status } = props.prospect
  if (status.kind === 'let_go' || status.kind === 'said_no') return null
  return (
    <footer className="flex flex-col gap-1.5 border-t border-mist bg-paper-tint card-x py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {status.kind === 'new' ? <NewActions {...props} /> : <SaidNoButton {...props} />}
        <LetGoButton {...props} />
      </div>
      {props.run.error !== null && <ErrorLine>{props.run.error}</ErrorLine>}
    </footer>
  )
}

/** A new prospect: draft the one email, then say how it went out. Past the week's budget a first draft waits, and says until when. */
function NewActions(props: CardProps & { run: BacklinkRun }) {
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

/** They wrote back no, or asked not to be written to: the site is closed for good, for backlinks too. */
function SaidNoButton(props: CardProps & { run: BacklinkRun }) {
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

function LetGoButton(props: CardProps & { run: BacklinkRun }) {
  const letGo = useMutation(api.private.prospects.letGo)
  const { prospect } = props
  const release = () => {
    const send = () => letGo({ prospectId: prospect._id })
    if (props.actions === null) props.run.run('let_go', send, '', true)
    else props.actions.later(`Let ${prospect.name} go.`, send)
  }
  return (
    <Button size="sm" variant="ghost" busy={props.run.busy('let_go')} onClick={release}>
      Let go
    </Button>
  )
}
