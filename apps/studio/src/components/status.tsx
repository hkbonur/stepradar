import type { JobStatus } from '@stepradar/shared'
import { cn } from '@/lib/cn'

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
