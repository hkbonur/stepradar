import { api } from '@stepradar/convex/_generated/api'
import { SITE_ANSWER_LABELS, SITE_ANSWER_LIMIT, liveWords, type ContactWay } from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import React from 'react'
import { DraftButton, MessageText, type Backlink } from './backlink-parts'
import { useCardRun, type CardRun } from './outreach-parts'
import type { ItemActions } from './open-item-parts'
import { Button, ClampedText, Collapsible, ErrorLine, Textarea } from './ui'
import { relativeTime } from '@/lib/format'

/**
 * One backlink as a card (ADR 0014, decisions 5, 6 and 8, and the
 * operator's answers of 2026-12-05; DESIGN.md, Backlinks), on the Backlinks
 * page and in the inbox. Above its box what was read (`children`); in the
 * box where it stands, the drafted message and what the site wrote back,
 * and at the box's foot, past a hairline, what the operator does next and
 * nothing else, so its actions never mix with its words. Its steps are said
 * through `actions`: in the inbox Let go waits for Undo.
 */

type Status = Backlink['status']
type CardProps = { backlink: Backlink; nextMessageAt: number | null; actions: ItemActions }
type PartProps = CardProps & { run: CardRun }

const CONTACT_WORDS: Record<ContactWay, string> = { email: 'Emailed', form: 'Sent through their form', submitted: 'Submitted' }

export function BacklinkCard(props: CardProps & { children: React.ReactNode }) {
  const run = useCardRun(props.actions)
  return (
    <div className="flex flex-col gap-4">
      {props.children}
      <article className="surface overflow-hidden has-[:is(textarea,input):focus]:border-accent has-[:is(textarea,input):focus]:ring-2 has-[:is(textarea,input):focus]:ring-accent/20">
        <div className="flex flex-col gap-3 px-4 py-3 empty:hidden">
          <StatusContent {...props} run={run} />
        </div>
        <ActionBand {...props} run={run} />
      </article>
    </div>
  )
}

/** The message a contacted backlink may be drafted next, in its band: an answer the site waits for, else the follow-up when due. */
function contactedDraft(backlink: Backlink): 'answer' | 'follow_up' | null {
  const answer = backlink.siteAnswer
  if (answer !== undefined && answer.kind !== 'declined' && answer.sentAt === null) return 'answer'
  return backlink.wait === 'follow_up' ? 'follow_up' : null
}

// ---- What the operator reads ----

function StatusContent(props: PartProps) {
  const { backlink } = props
  const { status } = backlink
  switch (status.kind) {
    case 'new':
      if (backlink.message === undefined) return null
      return (
        <MessageText message={backlink.message} label={`Message to ${backlink.host}, to send yourself`} mail backlink={backlink} flush />
      )

    case 'contacted':
      return <ContactedContent {...props} status={status} />
    case 'lost':
      return (
        <>
          <p className="text-[13px] font-medium text-signal-red-deep">
            Lost {relativeTime(status.at)}: the page {liveWords(status.found)} when it went live, and now{' '}
            {status.left === null ? 'has neither link nor name' : liveWords(status.left)}.
          </p>
          {backlink.askedBack !== undefined && (
            <p className="text-xs text-ash">You asked them once already, {relativeTime(backlink.askedBack.at)}: let it go.</p>
          )}
          {backlink.askedBack === undefined && backlink.askBack !== undefined && (
            <MessageText message={backlink.askBack} label={`Message to ${backlink.host}, asking for it back`} mail backlink={backlink} />
          )}
        </>
      )
    case 'live':
      return (
        <p className="text-[13px] font-medium text-field-green-deep">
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

/**
 * A site the operator wrote to: when and how, and that its page is read
 * each week; what it wrote back, with the answer drafted to it; with no
 * answer a week on, the follow-up; and where to paste what it wrote.
 */
function ContactedContent(props: PartProps & { status: Extract<Status, { kind: 'contacted' }> }) {
  const { backlink, status, run } = props
  const how = backlink.askedBack === undefined ? CONTACT_WORDS[status.contacted.way] : 'Asked back'
  return (
    <>
      <p className="text-xs text-ash">
        {how} {relativeTime(status.contacted.at)}. Its page is read each week for eight weeks
        {status.checkedAt === null ? '' : `, last ${relativeTime(status.checkedAt)}`}.
        {backlink.followedUpAt === undefined ? '' : ` Followed up ${relativeTime(backlink.followedUpAt)}.`}
      </p>
      {backlink.siteAnswer !== undefined && <SiteAnswer backlink={backlink} answer={backlink.siteAnswer} />}
      {backlink.wait === 'follow_up' && backlink.followUp !== undefined && (
        <MessageText
          message={backlink.followUp}
          label={`Follow-up to ${backlink.host}: no answer a week after you wrote`}
          mail
          backlink={backlink}
        />
      )}
      {status.contacted.way !== 'submitted' && <PasteAnswer backlink={backlink} run={run} again={backlink.siteAnswer !== undefined} />}
    </>
  )
}

/** What the site wrote back, as the session read it, and the answer drafted to it, until the operator says they sent it. */
function SiteAnswer(props: { backlink: Backlink; answer: NonNullable<Backlink['siteAnswer']> }) {
  const { backlink, answer } = props
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-paper-tint p-3">
      <p className="text-xs text-ash">
        <span className="font-semibold text-graphite">They wrote back: {SITE_ANSWER_LABELS[answer.kind]}</span> · read{' '}
        {relativeTime(answer.at)}
      </p>
      <p className="text-[13px] text-graphite">{answer.summary}</p>
      <ClampedText text={answer.text} more="Their whole answer" className="text-xs text-ash" />
      {answer.kind === 'declined' && (
        <p className="text-xs font-medium text-ink">They said no: mark it below, and the site is never kept again.</p>
      )}
      {answer.kind !== 'declined' && answer.sentAt !== null && (
        <p className="text-xs text-ash">You answered {relativeTime(answer.sentAt)}.</p>
      )}
      {answer.kind !== 'declined' && answer.sentAt === null && answer.answer !== null && (
        <MessageText
          message={answer.answer}
          label={`Your answer to ${backlink.host}, to send in the same thread`}
          mail={false}
          backlink={backlink}
        />
      )}
    </div>
  )
}

/** Where the operator pastes what a site wrote back, for the session to read: folded until they need it. */
function PasteAnswer(props: { backlink: Backlink; run: CardRun; again: boolean }) {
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

// ---- What the operator does ----

/** The band at the card's foot: drafting at the left, what the operator did at the right, Let go last; none once nothing is left to do. */
function ActionBand(props: PartProps) {
  const { status } = props.backlink
  if (status.kind !== 'new' && status.kind !== 'contacted' && status.kind !== 'lost') return null
  return (
    <footer className="flex flex-col gap-1.5 border-t border-paper-warm px-3 py-2.5 first:border-t-0">
      <div className="flex flex-wrap items-center gap-2">
        <StatusActions {...props} status={status} />
      </div>
      {props.run.error !== null && <ErrorLine>{props.run.error}</ErrorLine>}
    </footer>
  )
}

function StatusActions(props: PartProps & { status: Extract<Status, { kind: 'new' | 'contacted' | 'lost' }> }) {
  switch (props.status.kind) {
    case 'new':
      return <NewActions {...props} />
    case 'contacted':
      return <ContactedActions {...props} />
    case 'lost':
      return <LostActions {...props} />
  }
}

/** Let go, for a new, contacted or lost backlink, through `actions`: in the inbox it waits a few seconds for Undo. */
function LetGoButton(props: PartProps) {
  const letGo = useMutation(api.private.backlinks.letGo)
  const { backlink } = props
  const release = () => {
    const send = () => letGo({ backlinkId: backlink._id })
    props.actions.later(`Let ${backlink.host} go.`, send)
  }
  return (
    <Button size="sm" variant="ghost" busy={props.run.busy('let_go')} onClick={release}>
      Let go
    </Button>
  )
}

/** A new backlink: draft the first message, then say how it went out; a directory is submitted to instead. */
function NewActions(props: PartProps) {
  const { backlink, run } = props
  const contacted = useMutation(api.private.backlinks.contacted)
  const mark = (way: ContactWay) =>
    run.run(way, () => contacted({ backlinkId: backlink._id, way }), `${CONTACT_WORDS[way]}: ${backlink.host}.`, true)
  if (backlink.selfServe)
    return (
      <>
        <Button size="sm" variant="primary" busy={run.busy('submitted')} onClick={() => mark('submitted')}>
          Submitted
        </Button>
        <div className="ml-auto">
          <LetGoButton {...props} />
        </div>
      </>
    )
  const drafted = backlink.message !== undefined
  return (
    <>
      <DraftButton {...props} purpose="first" drafted={drafted} />
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {/* Drafting comes first; once there is a message, sending it is the step. */}
        <Button size="sm" variant={drafted ? 'primary' : 'outline'} busy={run.busy('email')} onClick={() => mark('email')}>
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

/** A contacted backlink: draft the answer or the follow-up and say it was sent; mark a no; let it go. */
function ContactedActions(props: PartProps) {
  const { backlink, run } = props
  const saidNo = useMutation(api.private.backlinks.saidNo)
  const followedUp = useMutation(api.private.backlinks.followedUp)
  const answered = useMutation(api.private.backlinks.answered)
  const draft = contactedDraft(backlink)
  const drafted =
    draft === 'answer' ? backlink.siteAnswer !== undefined && backlink.siteAnswer.answer !== null : backlink.followUp !== undefined
  const sent =
    draft === 'answer'
      ? { label: 'Sent the answer', send: () => answered({ backlinkId: backlink._id }), said: `Answered ${backlink.host}.` }
      : { label: 'Sent the follow-up', send: () => followedUp({ backlinkId: backlink._id }), said: `Followed up with ${backlink.host}.` }
  return (
    <>
      {draft !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <DraftButton {...props} purpose={draft} drafted={drafted} />
          {drafted && (
            <Button size="sm" variant="primary" busy={run.busy('sent')} onClick={() => run.run('sent', sent.send, sent.said, true)}>
              {sent.label}
            </Button>
          )}
        </div>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={backlink.siteAnswer?.kind === 'declined' ? 'primary' : 'outline'}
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

/** A lost backlink: draft the message asking for it back and say how it went out, once; then only Let go. */
function LostActions(props: PartProps) {
  const { backlink, run } = props
  const askedBack = useMutation(api.private.backlinks.askedBack)
  const ask = (way: 'email' | 'form') =>
    run.run(way, () => askedBack({ backlinkId: backlink._id, way }), `Asked ${backlink.host} to put it back.`, true)
  if (backlink.askedBack !== undefined)
    return (
      <div className="ml-auto">
        <LetGoButton {...props} />
      </div>
    )
  const drafted = backlink.askBack !== undefined
  return (
    <>
      <DraftButton {...props} purpose="ask_back" drafted={drafted} />
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <Button size="sm" variant={drafted ? 'primary' : 'outline'} busy={run.busy('email')} onClick={() => ask('email')}>
          Asked by email
        </Button>
        <Button size="sm" variant="outline" busy={run.busy('form')} onClick={() => ask('form')}>
          Asked through their form
        </Button>
        <LetGoButton {...props} />
      </div>
    </>
  )
}
