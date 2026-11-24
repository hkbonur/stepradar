import { ClaudeCodeCommands } from '@/components/claude-code'
import { Button } from '@/components/ui'
import { relativeTime } from '@/lib/format'
import { LiveCheck, QuietButton, StepCard } from './setup-frame'

/**
 * Step 2, Claude Code (CONTEXT.md, Session): the plugin and
 * `/stepradar:listen`, with a live check that waits until a session asked
 * Stepradar for work. Skip for now goes on without one; the inbox's blocker
 * says so while asks wait.
 */
export function ClaudeCodeStep(props: {
  listening: boolean
  lastSeenAt: number | null
  onBack?: () => void
  onDone: () => void
  onSkip: () => void
}) {
  return (
    <StepCard
      title="Connect Claude Code"
      lead="Stepradar thinks with your own Claude session: it reads threads, drafts replies and judges them on your subscription. No API key."
      onBack={props.onBack}
      actions={
        <>
          {!props.listening && <QuietButton onClick={props.onSkip}>Skip for now</QuietButton>}
          <Button variant="primary" disabled={!props.listening} onClick={props.onDone}>
            Continue
          </Button>
        </>
      }
    >
      <ClaudeCodeCommands />
      <LiveCheck
        connected={props.listening}
        waiting="Waiting for a session…"
        done={
          <>
            <span className="font-medium">Session connected.</span>
            {props.lastSeenAt !== null && <> It last asked Stepradar for work {relativeTime(props.lastSeenAt)}.</>}
          </>
        }
      />
      <p className="text-[13px] text-ash">
        Stepradar drafts while a session listens. Close Claude Code and the threads wait until you open it again.
      </p>
    </StepCard>
  )
}
