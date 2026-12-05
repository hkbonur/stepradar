import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { LISTEN_COMMAND, PLATFORM_KIND_LABELS, communityLabel, extensionSeen, placeLabel, plural } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { CopyCommand } from '@/components/copy-button'
import { Alert, Button, ErrorLine, type FormState } from '@/components/ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { LiveCheck, StepCard, type SetupAccount, type SetupProgress } from './setup-frame'

/** A line of the first listen: what it says, and the dot that says where it stands. */
type Line = { key: string; tone: 'waits' | 'works' | 'done' | 'failed'; text: React.ReactNode }

const DOTS: Record<Line['tone'], string> = {
  waits: 'bg-smoke',
  works: 'bg-note-blue',
  done: 'bg-field-green',
  failed: 'bg-signal-red',
}

const READ_STATUS: Record<'queued' | 'claimed' | 'answered', { tone: Line['tone']; text: string }> = {
  queued: { tone: 'waits', text: 'waits for the extension' },
  claimed: { tone: 'works', text: 'the extension is reading it' },
  answered: { tone: 'done', text: 'read' },
}

/**
 * Where the first listen came to, once nothing of it runs: drafts waiting
 * (it worked), threads kept that wait for the writer, nobody found, or what
 * was found passed on by the writer.
 */
type Outcome = { kind: 'drafts'; count: number; newest: Id<'replies'> } | { kind: 'heard' } | { kind: 'none' } | { kind: 'passed' }

/**
 * Step 6, a first listen: Listen now sweeps the new account at once, and the
 * step shows it as Stepradar sees it: each subreddit the extension is asked
 * to read and its search of the site, the listen jobs with what they read and
 * kept, the writer at work, and the drafts it came to, with the newest to
 * open. It worked once a draft waits; what stands in the way is said before
 * Listen now: an extension not seen for an account that reads through it,
 * and a Claude Code session not listening. Then the inbox.
 */
export function FirstListenStep(props: {
  account: SetupAccount
  mode: SetupProgress['mode']
  session: SetupProgress['session']
  extensionLastClaimAt: number | null
  now: number
  onBack?: () => void
  /** Opens the extension step, where the steps hold one; absent where they do not. */
  onOpenExtension: (() => void) | undefined
  /** Ends the setup on the inbox, opened on `item` when given. */
  onFinish: (item?: Id<'replies'>) => void
}) {
  const listenNow = useMutation(api.private.replies.listenNow)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const { account } = props
  const where =
    account.platform === 'reddit'
      ? new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(account.listensIn.map((name) => communityLabel('reddit', name)))
      : placeLabel(account)
  const send = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await listenNow({ accountId: account._id })
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const lines = firstListenLines(account)
  const working = lines.some((line) => line.tone === 'waits' || line.tone === 'works')
  // A read, a listen or the writer still at work: the outcome waits for them.
  const outcome = account.listened && !working ? outcomeOf(account) : null
  // In mock mode nothing is read through the extension or asked of a session, so neither stands in the way.
  const needsExtension = readsWaitOnExtension(props.mode, account, props.extensionLastClaimAt, props.now)
  const needsSession = props.mode === 'real' && !props.session.listening
  return (
    <StepCard
      title="First listen"
      lead={`Stepradar reads ${where} now. It worked once a drafted reply waits in your inbox, usually within a few minutes.`}
      onBack={props.onBack}
      actions={
        <>
          {account.listened && !working && (
            <Button busy={state.status === 'saving'} onClick={() => void send()}>
              Listen again
            </Button>
          )}
          {outcome?.kind === 'drafts' && (
            <Button variant="primary" onClick={() => props.onFinish(outcome.newest)}>
              {outcome.count === 1 ? 'Open the draft' : 'Open the drafts'}
            </Button>
          )}
          {account.listened && outcome?.kind !== 'drafts' && (
            <Button variant="primary" onClick={() => props.onFinish()}>
              Go to your inbox
            </Button>
          )}
          {!account.listened && (
            <Button variant="primary" busy={state.status === 'saving'} onClick={() => void send()}>
              Listen now
            </Button>
          )}
        </>
      }
    >
      <div aria-live="polite" className="space-y-4">
        {needsExtension && (
          <Alert tone="warning" title={`The Chrome extension has not checked in, so ${PLATFORM_KIND_LABELS[account.platform]} is not read`}>
            <div className="space-y-2">
              <p>
                Stepradar reads {PLATFORM_KIND_LABELS[account.platform]} through its extension in your Chrome. Its reads wait until it asks
                for work.
              </p>
              {props.onOpenExtension !== undefined && (
                <Button size="sm" onClick={props.onOpenExtension}>
                  Set up the extension
                </Button>
              )}
            </div>
          </Alert>
        )}
        {needsSession && (
          <Alert tone="warning" title="Claude Code is not listening, so nothing is judged or drafted">
            <div className="space-y-2">
              <p>
                {props.session.waiting > 0 && (
                  <>
                    <span className="tabular">{props.session.waiting}</span> {plural(props.session.waiting, 'ask waits', 'asks wait')} for
                    it.{' '}
                  </>
                )}
                Run this in Claude Code and leave it running:
              </p>
              <CopyCommand command={LISTEN_COMMAND} />
            </div>
          </Alert>
        )}
        {lines.length === 0 && !account.listened && (
          <p className="text-sm text-graphite">
            Nothing is read until you press Listen now. After this, Stepradar listens every hour by itself.
          </p>
        )}
        {lines.length === 0 && account.listened && (
          <p className="text-sm text-graphite">
            Stepradar listened for this account before. It listens every hour by itself; what it keeps waits in the inbox.
          </p>
        )}
        {lines.length > 0 && (
          <ul className="divide-y divide-mist rounded-[10px] border border-mist">
            {lines.map((line) => (
              <li key={line.key} className="flex items-baseline gap-2.5 px-3.5 py-2.5 text-sm">
                <span aria-hidden className={cn('relative top-[-1px] size-2 shrink-0 rounded-full', DOTS[line.tone])} />
                <span className={cn('min-w-0', { 'text-signal-red-deep': line.tone === 'failed' })}>{line.text}</span>
              </li>
            ))}
          </ul>
        )}
        {outcome !== null && <OutcomeLine outcome={outcome} />}
        {lines.some((line) => line.key === 'kept') && outcome?.kind !== 'none' && (
          <p className="text-[13px] text-ash">Most threads have no customer in them. One or two found is a good first listen.</p>
        )}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
    </StepCard>
  )
}

/** Where the listening came to; null where the last hour holds no listen that ended to judge by, or only failed ones, which say so in red. */
/** Whether the account's reads wait on an extension not seen lately: on Reddit, X and LinkedIn in real mode. */
function readsWaitOnExtension(mode: SetupProgress['mode'], account: SetupAccount, lastClaimAt: number | null, now: number): boolean {
  if (mode !== 'real') return false
  if (account.platform === 'forum') return false
  return !extensionSeen(lastClaimAt, now)
}

function outcomeOf(account: SetupAccount): Outcome | null {
  const { replies } = account
  if (replies.newestDraft !== null) return { kind: 'drafts', count: replies.drafts, newest: replies.newestDraft }
  if (replies.heard > 0) return { kind: 'heard' }
  const done = account.jobs.filter((job) => job.status === 'done')
  if (done.length === 0) return null
  return done.some((job) => (job.kept ?? 0) > 0) ? { kind: 'passed' } : { kind: 'none' }
}

/** What the first listen came to, and what to do next. */
function OutcomeLine(props: { outcome: Outcome }) {
  switch (props.outcome.kind) {
    case 'drafts':
      return (
        <LiveCheck
          connected
          waiting={null}
          done={
            <>
              <span className="font-medium">It worked.</span>{' '}
              {props.outcome.count === 1 ? (
                'A drafted reply waits in your inbox, judged and ready to read.'
              ) : (
                <>
                  <span className="tabular">{props.outcome.count}</span> drafted replies wait in your inbox, judged and ready to read.
                </>
              )}
            </>
          }
        />
      )
    case 'heard':
      return (
        <p className="text-sm text-graphite">
          What it found waits for the writer, which drafts within the account’s replies a day. It shows in your inbox once written.
        </p>
      )
    case 'none':
      return (
        <p className="text-sm text-graphite">
          Nobody this time, which is common on a first listen. Stepradar listens every hour by itself. Back widens where it listens; more
          search terms in Settings widen what it looks for.
        </p>
      )
    case 'passed':
      return (
        <p className="text-sm text-graphite">
          The writer passed on what it found, each with why on the account’s page. Stepradar listens every hour by itself.
        </p>
      )
  }
}

/** What the first listen shows, from what Stepradar has: each subreddit's read, the jobs at work, what they read and kept, the writer, and every failure in its words. */
function firstListenLines(account: SetupAccount): Line[] {
  const reads: Line[] = account.reads.map((read) => {
    // Null is the site's search for the product profile's words: with every sweep on Reddit, the whole sweep on X and LinkedIn.
    const label = read.subreddit === null ? `${PLATFORM_KIND_LABELS[account.platform]}’s search` : communityLabel('reddit', read.subreddit)
    const key = `read-${read.subreddit ?? 'search'}`
    if (read.status === 'failed') return { key, tone: 'failed', text: `${label}: the extension could not read it. ${read.error ?? ''}` }
    const status = READ_STATUS[read.status]
    return { key, tone: status.tone, text: `${label}: ${status.text}` }
  })
  const working = account.jobs.filter((job) => job.status === 'queued' || job.status === 'running').length
  const done = account.jobs.filter((job) => job.status === 'done' && job.read !== null)
  const read = done.reduce((sum, job) => sum + (job.read ?? 0), 0)
  const kept = done.reduce((sum, job) => sum + (job.kept ?? 0), 0)
  const failed = account.jobs.flatMap((job, index) =>
    job.status === 'failed' ? [{ key: `failed-${index}`, tone: 'failed' as const, text: job.error ?? 'The listen failed.' }] : []
  )
  const writing = account.writes.some((write) => write.status === 'queued' || write.status === 'running')
  const writeFailed = account.writes.flatMap((write, index) =>
    write.status === 'failed'
      ? [{ key: `write-failed-${index}`, tone: 'failed' as const, text: write.error ?? 'Writing the replies failed.' }]
      : []
  )
  return [
    ...reads,
    ...(working > 0
      ? [{ key: 'working', tone: 'works' as const, text: 'Reading the threads, and keeping the ones with a customer in them…' }]
      : []),
    ...(done.length > 0
      ? [
          {
            key: 'kept',
            tone: 'done' as const,
            text: (
              <>
                Read <span className="tabular">{read}</span> {plural(read, 'thread', 'threads')}, found{' '}
                <span className="tabular">{kept}</span>.
              </>
            ),
          },
        ]
      : []),
    ...failed,
    ...(writing ? [{ key: 'writing', tone: 'works' as const, text: 'Drafting replies to what it found, and judging each one…' }] : []),
    ...writeFailed,
  ]
}
