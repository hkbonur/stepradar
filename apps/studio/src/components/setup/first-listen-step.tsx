import { api } from '@stepradar/convex/_generated/api'
import { LISTEN_COMMAND, PLATFORM_KIND_LABELS, communityLabel, placeLabel, plural } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { CopyCommand } from '@/components/copy-button'
import { Button, ErrorLine, type FormState } from '@/components/ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { StepCard, type SetupAccount, type SetupProgress } from './setup-frame'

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
 * Step 6, a first listen: Listen now sweeps the new account at once, and the
 * step shows it as Stepradar sees it: each subreddit the extension is asked
 * to read and its search of Reddit, the listen jobs with what they read and kept, and the asks that
 * wait for a Claude session. Then the inbox, where what it kept waits.
 */
export function FirstListenStep(props: {
  account: SetupAccount
  session: SetupProgress['session']
  onBack?: () => void
  onFinish: () => void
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
  const asksWait = props.session.needed && !props.session.listening && props.session.waiting > 0
  return (
    <StepCard
      title="First listen"
      lead={`Stepradar reads ${where} now, so you see what it finds before you leave the setup.`}
      onBack={props.onBack}
      actions={
        <>
          {account.listened && !working && (
            <Button busy={state.status === 'saving'} onClick={() => void send()}>
              Listen again
            </Button>
          )}
          {account.listened ? (
            <Button variant="primary" onClick={props.onFinish}>
              Go to your inbox
            </Button>
          ) : (
            <Button variant="primary" busy={state.status === 'saving'} onClick={() => void send()}>
              Listen now
            </Button>
          )}
        </>
      }
    >
      <div aria-live="polite" className="space-y-4">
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
        {asksWait && (
          <div className="space-y-2 text-sm">
            <p className="text-alert-amber-deep">
              <span className="tabular">{props.session.waiting}</span> {plural(props.session.waiting, 'ask waits', 'asks wait')} for Claude
              Code. Run this in a Claude Code session:
            </p>
            <CopyCommand command={LISTEN_COMMAND} />
          </div>
        )}
        {lines.some((line) => line.key === 'kept') && (
          <p className="text-[13px] text-ash">Most threads have no customer in them. One or two found is a good first listen.</p>
        )}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
    </StepCard>
  )
}

/** What the first listen shows, from what Stepradar has: each subreddit's read, the jobs at work, what they read and kept, and every failure in its words. */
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
                {kept > 0 && ' What it found waits in your inbox, with a drafted reply once written.'}
              </>
            ),
          },
        ]
      : []),
    ...failed,
  ]
}
