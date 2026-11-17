import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { JOB_KIND_LABELS } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { JobDot } from './status'
import { cn } from '@/lib/cn'
import { relativeTime } from '@/lib/format'

/** A job as the backend lists it: the row and what it did (core/jobs.ts `jobOutcome`). */
export type JobRow = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>['jobs'][number]

/** What a job did, in words: its outcome line, why it did nothing, or its status. */
function jobWords(job: JobRow): string | null {
  if (job.outcome.kind === 'did') return job.outcome.line
  if (job.outcome.kind === 'skipped') return `did nothing: ${job.outcome.why}`
  if (job.status === 'queued' || job.status === 'running') return job.status
  return null
}

/**
 * Recent jobs, newest first, one line each: a dot, what the job is, what it
 * did (what a sweep read and kept, or why it did nothing, in amber), when,
 * and a failure's reason with Retry. `account` names each job's account where
 * the list holds several.
 */
export function JobList(props: { jobs: JobRow[]; account?: (job: JobRow) => string | null }) {
  const retry = useMutation(api.private.jobs.retry)
  return (
    <ul className="space-y-1.5 font-mono text-[11px]">
      {props.jobs.map((job) => {
        const words = jobWords(job)
        const account = props.account?.(job) ?? null
        return (
          <li key={job._id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <JobDot status={job.outcome.kind === 'skipped' ? 'skipped' : job.status} />
            <span className="text-graphite">{JOB_KIND_LABELS[job.kind]}</span>
            {account !== null && <span className="text-ash">{account}</span>}
            <span className="ml-auto text-ash">{relativeTime(job.finishedAt ?? job.startedAt ?? job.createdAt)}</span>
            {job.status === 'failed' && (
              <button type="button" className="text-ink hover:underline" onClick={() => void retry({ jobId: job._id })}>
                Retry
              </button>
            )}
            {words !== null && (
              <span className={cn('basis-full pl-3.5', job.outcome.kind === 'skipped' ? 'text-alert-amber-deep' : 'text-ash')}>
                {words}
              </span>
            )}
            {job.error && <span className="basis-full truncate pl-3.5 text-signal-red-deep">{job.error}</span>}
          </li>
        )
      })}
    </ul>
  )
}

/** How many of the jobs failed, for a folded list's summary. */
export function failedJobs(jobs: Pick<Doc<'jobs'>, 'status'>[]): number {
  return jobs.filter((job) => job.status === 'failed').length
}
