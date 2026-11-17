import type { Doc } from '@stepradar/convex/_generated/dataModel'
import type { JobStatus } from '@stepradar/shared'
import { cn } from '@/lib/cn'
import { relativeTime } from '@/lib/format'
import { ErrorLine } from './ui'

type JobLine = Pick<Doc<'jobs'>, 'status' | 'createdAt' | 'startedAt' | 'finishedAt' | 'error'>

const JOB_STATUS_WORDS: Record<JobStatus, string> = { queued: 'Queued', running: 'Running', done: 'Done', failed: 'Failed' }

/**
 * A job's status as a 6px dot (DESIGN.md, Job state): green done, amber done
 * without doing anything (a missing key, replies off), red failed, blue
 * running, fog queued. Decorative; the status word or the job list beside it
 * says the same in text.
 */
export function JobDot(props: { status: JobStatus | 'skipped'; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-1.5 shrink-0 rounded-full', props.className, {
        'bg-field-green': props.status === 'done',
        'bg-alert-amber': props.status === 'skipped',
        'bg-signal-red': props.status === 'failed',
        'bg-note-blue': props.status === 'running',
        'bg-fog': props.status === 'queued',
      })}
    />
  )
}

/**
 * Where the job a button queued stands, for the buttons that queue one (Import
 * from X, Learn the voice): a dot and a word with when it last moved, and a
 * failed job's error under it, which is where a refusal from the agent shows.
 * It is not a live region itself: the caller wraps it in a polite live region
 * that stays mounted, so the first job appearing is announced as well as each
 * change from queued to done.
 */
export function JobState(props: { job: JobLine }) {
  const job = props.job
  return (
    <div className="space-y-1.5">
      <p className="flex items-center gap-2 font-mono text-[11px] text-ash">
        <JobDot status={job.status} />
        {JOB_STATUS_WORDS[job.status]} {relativeTime(job.finishedAt ?? job.startedAt ?? job.createdAt)}
      </p>
      {job.status === 'failed' && job.error && <ErrorLine>{job.error}</ErrorLine>}
    </div>
  )
}
