import { ClaudeCodeCommands } from '@/components/claude-code'
import { Button } from '@/components/ui'
import { relativeTime } from '@/lib/format'
import { LiveCheck, QuietButton, StepCard } from './setup-frame'

/**
 * Step 1, Claude Code (CONTEXT.md, Session), first so the product step can ask it for proposals: the plugin and
 * `/stepradar:listen`, with a live check that waits until a session asked
 * Stepradar for work. Skip for now goes on without one; the inbox's blocker
 * says so while asks wait. Once a session was seen, Continue goes on even
 * while none listens: the inbox says so from then on.
 */
export function ClaudeCodeStep(props: {
  done: boolean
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
          {!props.done && <QuietButton onClick={props.onSkip}>Skip for now</QuietButton>}
          <Button variant="primary" disabled={!props.done} onClick={props.onDone}>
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
