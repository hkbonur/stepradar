import { api } from '@stepradar/convex/_generated/api'
import { aiAnswerNames, aiAnswerWords, bareHost, plural, type BacklinkStatusKind } from '@stepradar/shared'
import { ArrowSquareOutIcon, CaretRightIcon, GoogleLogoIcon } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useAction } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { backlinkTab } from './backlink-parts'
import type { Say } from './list-detail'
import { Button, ClampedText, Collapsible, Count, ErrorLine, StatusDot } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'

/**
 * One AI question open, as a chat (ADR 0024, decisions 1 and 2): the
 * question as the operator's bubble at the right, what Google answered at
 * the left with what it names and the pages it cites, each to add to the
 * backlinks, and the weeks before folded above, a line each. Nothing is
 * typed here: the AI questions are asked weekly.
 */

export type Asked = FunctionReturnType<typeof api.private.aiAnswers.list>['questions'][number]
type Answer = Asked['answers'][number]
type Shown = Extract<Answer['overview'], { kind: 'shown' }>
type Citation = Shown['citations'][number]

type Added = FunctionReturnType<typeof api.private.aiAnswers.addToBacklinks>
type AddState = { status: 'adding' } | { status: 'error'; message: string }

/** How many earlier answers stand over the question at once: more would push it down the page. */
const EARLIER_SHOWN = 3

/** Adds cited pages to the backlinks, each on its own while others are read, and says what came of each. */
export function useAddToBacklinks(say: Say) {
  const addToBacklinks = useAction(api.private.aiAnswers.addToBacklinks)
  // By address, kept above the open question: a page takes the session a minute, and the operator may read on meanwhile.
  const [states, setStates] = React.useState<ReadonlyMap<string, AddState>>(new Map())
  const set = (url: string, state: AddState | null) =>
    setStates((current) => {
      const next = new Map(current)
      if (state === null) next.delete(url)
      else next.set(url, state)
      return next
    })
  const add = (answerId: Answer['_id'], url: string) => {
    if (states.get(url)?.status === 'adding') return
    set(url, { status: 'adding' })
    addToBacklinks({ answerId, url }).then(
      (added) => {
        set(url, null)
        say(addedWords(added), 'done')
      },
      (caught: unknown) => {
        // Why is on its row; the line under the bar is seen from another question too.
        set(url, { status: 'error', message: errorMessage(caught) })
        say(`${bareHost(url)} was not added to your backlinks.`, 'failed')
      }
    )
  }
  return { add, stateOf: (url: string) => states.get(url) }
}

type Adding = ReturnType<typeof useAddToBacklinks>

function addedWords(added: Added): string {
  const words = `Added ${bareHost(added.host)} to your backlinks`
  switch (added.kind) {
    case 'read':
      return `${words}.`
    case 'long_shot':
      return `${words}. A long shot: ${added.why}`
    case 'unread':
      return `${words}, but Stepradar could not read the page (${added.why}): write to the site yourself.`
  }
}

export function AiAnswerChat(props: { asked: Asked; sponsorName: string; titleId: string; adding: Adding }) {
  const { asked, sponsorName, adding } = props
  const [newest, ...before] = asked.answers
  return (
    <>
      {before.length > 0 && <EarlierAnswers answers={before} sponsorName={sponsorName} adding={adding} />}
      <h2
        id={props.titleId}
        tabIndex={-1}
        className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-paper-warm px-4 py-2.5 text-sm leading-relaxed text-pretty text-ink outline-none"
      >
        {asked.question}
      </h2>
      {newest === undefined ? (
        <p className="text-[13px] text-ash">Not asked yet. Ask now reads what Google’s AI Overview answers.</p>
      ) : (
        <GoogleAnswer answer={newest} sponsorName={sponsorName} adding={adding} />
      )}
    </>
  )
}

/** The weeks before, oldest first as in a chat: a line each that opens, the last few until the operator asks for the rest. */
function EarlierAnswers(props: { answers: Answer[]; sponsorName: string; adding: Adding }) {
  const [all, setAll] = React.useState(false)
  const hidden = Math.max(0, props.answers.length - EARLIER_SHOWN)
  const shown = all ? props.answers : props.answers.slice(0, EARLIER_SHOWN)
  return (
    <section aria-label="Earlier answers" className="flex flex-col gap-1">
      {hidden > 0 && (
        <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((current) => !current)} className="-ml-2.5 self-start">
          {all ? 'Show fewer answers' : `Show ${hidden} earlier ${plural(hidden, 'answer', 'answers')}`}
        </Button>
      )}
      <div className="divide-y divide-mist *:py-1">
        {[...shown].reverse().map((answer) => (
          <Collapsible
            key={answer._id}
            summary={
              <span className="flex flex-wrap items-center gap-x-2">
                <span className="min-w-[6.75rem] font-normal text-ash tabular">{formatDateTime(answer.readAt)}</span>
                <StatusDot tone={toneOf(answer)} />
                {aiAnswerNames(answer.overview, props.sponsorName)}
              </span>
            }
          >
            <div className="pb-4 pl-5">
              <GoogleAnswer answer={answer} sponsorName={props.sponsorName} adding={props.adding} />
            </div>
          </Collapsible>
        ))}
      </div>
    </section>
  )
}

/** Green when the answer names the product. */
function toneOf(answer: Answer) {
  return answer.overview.kind === 'shown' && answer.overview.namesSponsor ? 'ok' : 'off'
}

/**
 * What Google answered one week, at the left beside its mark: the text and
 * what it names, then the pages it cites, which on a narrow screen take the
 * mark's column too.
 */
function GoogleAnswer(props: { answer: Answer; sponsorName: string; adding: Adding }) {
  const { answer } = props
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-6">
      <span className="flex size-7 items-center justify-center rounded-full border border-mist text-graphite">
        <GoogleLogoIcon size={14} weight="bold" aria-label="Google" />
      </span>
      <div className="flex flex-col gap-3 pt-1">
        {answer.overview.kind === 'shown' && (
          <div className="flex flex-col">
            <ClampedText
              text={answer.overview.text}
              more="Show the whole answer"
              lines={6}
              className="max-w-[65ch] text-sm leading-relaxed text-graphite"
            />
          </div>
        )}
        <Verdict answer={answer} sponsorName={props.sponsorName} />
      </div>
      {answer.overview.kind === 'shown' && (
        <div className="col-span-2 min-w-0 @lg:col-span-1 @lg:col-start-2">
          <Citations answerId={answer._id} citations={answer.overview.citations} adding={props.adding} />
        </div>
      )}
    </div>
  )
}

/** What the answer names, as measured, and when it was read. */
function Verdict(props: { answer: Answer; sponsorName: string }) {
  const { overview, readAt } = props.answer
  return (
    <p className="flex gap-2 text-[13px]">
      {/* Centred on the first line, so a verdict that wraps keeps its dot beside its start. */}
      <StatusDot tone={toneOf(props.answer)} className="mt-1.5" />
      <span className="flex flex-wrap gap-x-2">
        <span className="font-medium text-ink">{aiAnswerWords(overview, props.sponsorName)}</span>
        <span className="text-ash">read {relativeTime(readAt)}</span>
      </span>
    </p>
  )
}

/** The pages an AI answer cites, a row each: its site and title as a link out, and what the operator can do with it. */
function Citations(props: { answerId: Answer['_id']; citations: Citation[]; adding: Adding }) {
  const { citations } = props
  if (citations.length === 0) return <p className="text-[13px] text-ash">It cites no pages.</p>
  return (
    <section>
      <h3 className="flex items-center gap-2 text-title">
        Pages it cites
        <Count value={citations.length} />
      </h3>
      {citations.some(({ standing }) => standing.kind === 'open') && (
        <p className="mt-0.5 text-[13px] text-ash">Add one, and Claude reads it and finds how to reach its site.</p>
      )}
      <ul className="mt-2 divide-y divide-mist">
        {citations.map((citation) => (
          <li key={citation.link.kind === 'resolved' ? citation.link.url : citation.title} className="py-2.5">
            <CitationRow answerId={props.answerId} citation={citation} adding={props.adding} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function CitationRow(props: { answerId: Answer['_id']; citation: Citation; adding: Adding }) {
  const { title, link, standing } = props.citation
  const state = link.kind === 'resolved' ? props.adding.stateOf(link.url) : undefined
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        {link.kind === 'resolved' ? (
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="group/page flex min-w-0 flex-col rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <span className="flex items-center gap-1 text-[13px] font-medium text-ink group-hover/page:underline">
              <span className="truncate">{bareHost(link.url)}</span>
              <ArrowSquareOutIcon size={12} aria-hidden className="shrink-0 text-ash" />
            </span>
            <span className="truncate text-xs text-ash">{title}</span>
          </a>
        ) : (
          <span className="truncate text-[13px] text-graphite" title={link.why}>
            {title}
          </span>
        )}
        {link.kind === 'resolved' && standing.kind === 'open' ? (
          // Up to seventeen rows, so the step is a ghost label that meets the column's right edge, never a box per row.
          <Button
            size="sm"
            variant="ghost"
            busy={state?.status === 'adding'}
            onClick={() => props.adding.add(props.answerId, link.url)}
            className="-mr-2.5"
          >
            {state?.status === 'adding' ? 'Reading the page…' : 'Add to backlinks'}
            <span className="sr-only">: {title}</span>
          </Button>
        ) : (
          <Standing standing={standing} />
        )}
      </div>
      {state?.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/** A backlink's status, as a page cited on its site says it. */
const BACKLINK_WORDS: Record<BacklinkStatusKind, string> = {
  new: 'In backlinks',
  contacted: 'Written to',
  live: 'Live',
  lost: 'Lost',
  let_go: 'Written to, let go',
  said_no: 'Said no',
}

/** A cited page with nothing to add: its site's backlink, opened with a click, or why it cannot be one. */
function Standing(props: { standing: Citation['standing'] }) {
  const { standing } = props
  switch (standing.kind) {
    case 'open':
      return null
    case 'refused':
      return <span className="shrink-0 text-xs text-ash">{standing.why}</span>
    case 'backlink':
      return (
        <Link
          to="/backlinks"
          search={{ tab: backlinkTab(standing.status), id: standing.backlinkId }}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-xs text-ash outline-none hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11"
        >
          {BACKLINK_WORDS[standing.status]}
          <CaretRightIcon size={10} weight="bold" aria-hidden />
        </Link>
      )
  }
}
