import { api } from '@stepradar/convex/_generated/api'
import { SITE_ANSWER_LABELS, SITE_ANSWER_LIMIT, liveWords, type ContactWay } from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import React from 'react'
import { MessagePart, useBacklinkRun, type Backlink, type BacklinkRun, type Voice } from './backlink-parts'
import type { ItemActions } from './open-item-parts'
import { Button, ClampedText, Collapsible, ErrorLine, Textarea } from './ui'
import { relativeTime } from '@/lib/format'

/**
 * Where a backlink stands and what the operator does next (ADR 0014,
 * decisions 5, 6 and 8, and the operator's answers of 2026-12-05), one part
 * for each status: a new one is written to; a contacted one waits for the
 * site, takes what it wrote back and its answer, or the one follow-up a week
 * on; a lost one is asked back once; the rest say what became of them. In
 * the inbox Let go waits for Undo.
 */

type Status = Backlink['status']
type StandingProps = { backlink: Backlink; voices: Voice[]; nextMessageAt: number | null; actions: ItemActions | null }

const CONTACT_WORDS: Record<ContactWay, string> = { email: 'Emailed', form: 'Sent through their form', submitted: 'Submitted' }

export function BacklinkStanding(props: StandingProps) {
  const run = useBacklinkRun(props.actions)
  const { status } = props.backlink
  return (
    <>
      <StatusPart {...props} status={status} run={run} />
      {run.error !== null && <ErrorLine>{run.error}</ErrorLine>}
    </>
  )
}

function StatusPart(props: StandingProps & { status: Status; run: BacklinkRun }) {
  const { status } = props
  switch (status.kind) {
    case 'new':
      return <NewPart {...props} />
    case 'contacted':
      return <ContactedPart {...props} status={status} />
    case 'lost':
      return <LostPart {...props} status={status} />
    case 'live':
      return (
        <p className="text-xs font-medium text-ink">
          Live: the page {liveWords(status.found)}, read {relativeTime(status.checkedAt)}. It is read again each month.
        </p>
      )
    case 'said_no':
      return <p className="text-xs text-ash">They said no {relativeTime(status.at)}: the site is never kept again.</p>
    case 'let_go':
      return (
        <p className="text-xs text-ash">
          Let go {relativeTime(status.at)}
          {status.by === 'check' ? ': no link or mention eight weeks after it was contacted.' : '.'}
        </p>
      )
  }
}

/** Let go, for a new, contacted or lost backlink; in the inbox it waits a few seconds for Undo. */
function LetGoButton(props: { backlink: Backlink; actions: ItemActions | null; run: BacklinkRun }) {
  const letGo = useMutation(api.private.backlinks.letGo)
  const { backlink } = props
  const release = () => {
    const send = () => letGo({ backlinkId: backlink._id })
    if (props.actions === null) props.run.run('let_go', send, '', true)
    else props.actions.later(`Let ${backlink.host} go.`, send)
  }
  return (
    <Button size="sm" variant="ghost" className="ml-auto" busy={props.run.busy('let_go')} onClick={release}>
      Let go
    </Button>
  )
}

/** A new backlink: the first message, then how the operator reached the site; a directory is submitted to instead. */
function NewPart(props: StandingProps & { run: BacklinkRun }) {
  const { backlink, run } = props
  const contacted = useMutation(api.private.backlinks.contacted)
  const mark = (way: ContactWay) =>
    run.run(way, () => contacted({ backlinkId: backlink._id, way }), `${CONTACT_WORDS[way]}: ${backlink.host}.`, true)
  if (backlink.selfServe)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" busy={run.busy('submitted')} onClick={() => mark('submitted')}>
          Submitted
        </Button>
        <LetGoButton {...props} />
      </div>
    )
  return (
    <>
      <MessagePart
        {...props}
        purpose="first"
        message={backlink.message ?? null}
        label={`Message to ${backlink.host}, to send yourself`}
        mail
      />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {/* Drafting comes first; once there is a message, sending it is the step. */}
        <Button
          size="sm"
          variant={backlink.message === undefined ? 'outline' : 'primary'}
          busy={run.busy('email')}
          onClick={() => mark('email')}
        >
          Emailed
        </Button>
        <Button size="sm" variant="outline" busy={run.busy('form')} onClick={() => mark('form')}>
          Sent through their form
        </Button>
        <LetGoButton {...props} />
      </div>
    </>
  )
}

/**
 * A site the operator wrote to: when and how, and that its page is read
 * each week; what it wrote back, pasted in, with an answer drafted to it or,
 * when it says no, They said no; and with no answer a week on, the one
 * follow-up, until the operator says they sent it.
 */
function ContactedPart(props: StandingProps & { status: Extract<Status, { kind: 'contacted' }>; run: BacklinkRun }) {
  const { backlink, status, run } = props
  const saidNo = useMutation(api.private.backlinks.saidNo)
  const followedUp = useMutation(api.private.backlinks.followedUp)
  const declined = backlink.siteAnswer?.kind === 'declined'
  const how = backlink.askedBack === undefined ? CONTACT_WORDS[status.contacted.way] : 'Asked back'
  return (
    <>
      <p className="text-xs text-ash">
        {how} {relativeTime(status.contacted.at)}. Its page is read each week for eight weeks
        {status.checkedAt === null ? '' : `, last ${relativeTime(status.checkedAt)}`}.
        {backlink.followedUpAt === undefined ? '' : ` Followed up ${relativeTime(backlink.followedUpAt)}.`}
      </p>
      {backlink.siteAnswer !== undefined && <SiteAnswerPart {...props} answer={backlink.siteAnswer} />}
      {backlink.wait === 'follow_up' && (
        <>
          <MessagePart
            {...props}
            purpose="follow_up"
            message={backlink.followUp ?? null}
            label={`Follow-up to ${backlink.host}: no answer a week after you wrote`}
            mail
          />
        </>
      )}
      {status.contacted.way !== 'submitted' && <PasteAnswer backlink={backlink} run={run} again={backlink.siteAnswer !== undefined} />}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {backlink.wait === 'follow_up' && (
          <Button
            size="sm"
            variant={backlink.followUp === undefined ? 'outline' : 'primary'}
            busy={run.busy('followed_up')}
            onClick={() =>
              run.run('followed_up', () => followedUp({ backlinkId: backlink._id }), `Followed up with ${backlink.host}.`, true)
            }
          >
            Sent the follow-up
          </Button>
        )}
        <Button
          size="sm"
          variant={declined ? 'primary' : 'outline'}
          busy={run.busy('said_no')}
          onClick={() => run.run('said_no', () => saidNo({ backlinkId: backlink._id }), `${backlink.host} said no.`, true)}
        >
          They said no
        </Button>
        <LetGoButton {...props} />
      </div>
    </>
  )
}

/**
 * What the site wrote back, as the session read it, and the answer drafted
 * to it until the operator says they sent it; a no gets none.
 */
function SiteAnswerPart(props: StandingProps & { answer: NonNullable<Backlink['siteAnswer']>; run: BacklinkRun }) {
  const { answer } = props
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-mist bg-paper-tint p-3">
      <p className="text-xs text-ash">
        <span className="font-semibold text-graphite">They wrote back: {SITE_ANSWER_LABELS[answer.kind]}</span> · read{' '}
        {relativeTime(answer.at)}
      </p>
      <p className="text-[13px] text-graphite">{answer.summary}</p>
      <ClampedText text={answer.text} more="Their whole answer" className="text-xs text-ash" />
      <AnswerPart {...props} />
    </div>
  )
}

/** The answer to a site answer: none to a no, a line once sent, else its draft, Draft an answer and Sent the answer. */
function AnswerPart(props: StandingProps & { answer: NonNullable<Backlink['siteAnswer']>; run: BacklinkRun }) {
  const { backlink, answer, run } = props
  const answered = useMutation(api.private.backlinks.answered)
  if (answer.kind === 'declined')
    return <p className="text-xs font-medium text-ink">They said no: mark it below, and the site is never kept again.</p>
  if (answer.sentAt !== null) return <p className="text-xs text-ash">You answered {relativeTime(answer.sentAt)}.</p>
  return (
    <>
      <MessagePart
        {...props}
        purpose="answer"
        message={answer.answer}
        label={`Your answer to ${backlink.host}, to send in the same thread`}
        mail={false}
      />
      {answer.answer !== null && (
        <div>
          <Button
            size="sm"
            variant="primary"
            busy={run.busy('answered')}
            onClick={() => run.run('answered', () => answered({ backlinkId: backlink._id }), `Answered ${backlink.host}.`, true)}
          >
            Sent the answer
          </Button>
        </div>
      )}
    </>
  )
}

/** Where the operator pastes what a site wrote back, for the session to read: folded until they need it. */
function PasteAnswer(props: { backlink: Backlink; run: BacklinkRun; again: boolean }) {
  const siteAnswered = useAction(api.private.backlinks.siteAnswered)
  const [text, setText] = React.useState('')
  const id = React.useId()
  const { backlink, run } = props
  const read = () =>
    run.run(
      'site_answer',
      async () => {
        await siteAnswered({ backlinkId: backlink._id, text })
        setText('')
      },
      `Read what ${backlink.host} wrote back.`,
      false
    )
  return (
    <Collapsible summary={props.again ? 'They wrote again' : 'They wrote back'}>
      <div className="flex flex-col gap-2 pt-2">
        <label htmlFor={id} className="text-xs text-ash">
          Paste their answer: Claude reads what it asks for, and an answer can be drafted to it.
        </label>
        <Textarea id={id} value={text} rows={4} maxLength={SITE_ANSWER_LIMIT} onChange={(event) => setText(event.target.value)} />
        <div>
          <Button size="sm" busy={run.busy('site_answer')} disabled={text.trim() === ''} onClick={read}>
            Read their answer
          </Button>
        </div>
      </div>
    </Collapsible>
  )
}

/**
 * A backlink that lost the sponsor: what went live and what is left; once,
 * a message asking for it back and how the operator sent it, after which
 * its page is read again as contacted. Asked once already, it is let go.
 */
function LostPart(props: StandingProps & { status: Extract<Status, { kind: 'lost' }>; run: BacklinkRun }) {
  const { backlink, status, run } = props
  const askedBack = useMutation(api.private.backlinks.askedBack)
  const ask = (way: 'email' | 'form') =>
    run.run(way, () => askedBack({ backlinkId: backlink._id, way }), `Asked ${backlink.host} to put it back.`, true)
  return (
    <>
      <p className="text-xs font-medium text-signal-red-deep">
        Lost {relativeTime(status.at)}: the page {liveWords(status.found)} when it went live, and now{' '}
        {status.left === null ? 'has neither link nor name' : liveWords(status.left)}.
      </p>
      {backlink.askedBack === undefined ? (
        <>
          <MessagePart
            {...props}
            purpose="ask_back"
            message={backlink.askBack ?? null}
            label={`Message to ${backlink.host}, asking for it back`}
            mail
          />
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              variant={backlink.askBack === undefined ? 'outline' : 'primary'}
              busy={run.busy('email')}
              onClick={() => ask('email')}
            >
              Asked by email
            </Button>
            <Button size="sm" variant="outline" busy={run.busy('form')} onClick={() => ask('form')}>
              Asked through their form
            </Button>
            <LetGoButton {...props} />
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-ash">You asked once already, {relativeTime(backlink.askedBack.at)}: let it go.</p>
          <LetGoButton {...props} />
        </div>
      )}
    </>
  )
}
