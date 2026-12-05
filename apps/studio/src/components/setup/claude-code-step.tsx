import { LISTEN_COMMAND } from '@stepradar/shared'
import React from 'react'
import { CopyCommand } from '@/components/copy-button'
import { Button, Mono } from '@/components/ui'
import { relativeTime } from '@/lib/format'
import { pluginInstall, stepradarFolder } from '@/lib/plugin-install'
import { LiveCheck, QuietButton, StepCard, StillWaiting, WAITED_MS } from './setup-frame'

const PLUGIN_INSTALL = pluginInstall(stepradarFolder())

/**
 * Step 1, Claude Code (CONTEXT.md, Session), first so the product step can
 * ask it for proposals: the plugin, a Claude Code session, and
 * `/stepradar:listen` in it, with a live check that waits until a session
 * asked Stepradar for work, and what to check once it waited a while. Skip
 * for now goes on without one; the inbox's blocker says so while asks wait.
 * Once a session was seen, Continue goes on even while none listens: the
 * inbox says so from then on. In mock mode nothing asks a session, so the
 * step is done without one.
 */
export function ClaudeCodeStep(props: {
  done: boolean
  /** Whether the agents ask a session at all: real mode. */
  needed: boolean
  listening: boolean
  lastSeenAt: number | null
  /** The setup's clock: what to check shows once the step has waited WAITED_MS on it. */
  now: number
  onBack?: () => void
  onDone: () => void
  onSkip: () => void
}) {
  // The step mounts as it opens (its key is the step), so this is when it opened.
  const [openedAt] = React.useState(props.now)
  const waitedLong = !props.listening && props.now - openedAt >= WAITED_MS
  return (
    <StepCard
      title="Connect Claude Code"
      lead="Stepradar thinks with your own Claude Code session: it reads threads, drafts replies and judges them on your subscription. No API key."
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
      <ol className="list-decimal space-y-4 pl-5 text-sm marker:text-ash">
        <li className="space-y-2">
          <p>
            <span className="font-medium">Install the plugin, once,</span>
            <span className="text-graphite">
              {PLUGIN_INSTALL.named ? ' in a terminal:' : ' in a terminal, from the folder Stepradar is in:'}
            </span>
          </p>
          {PLUGIN_INSTALL.commands.map((command) => (
            <CopyCommand key={command} command={command} />
          ))}
        </li>
        <li className="space-y-2">
          <p>
            <span className="font-medium">Start Claude Code</span>
            <span className="text-graphite"> in a terminal, in any folder. A session open since before the install needs </span>
            <Mono>/reload-plugins</Mono>
            <span className="text-graphite"> first.</span>
          </p>
          <CopyCommand command="claude" />
        </li>
        <li className="space-y-2">
          <p>
            <span className="font-medium">Run this in Claude Code and leave it running.</span>{' '}
            <span className="text-graphite">It answers Stepradar’s agents; close it and the drafting waits until you run it again.</span>
          </p>
          <CopyCommand command={LISTEN_COMMAND} />
        </li>
      </ol>
      {props.needed ? (
        <LiveCheck
          connected={props.listening}
          waiting={<>Waiting for a session… This turns green within a minute of {LISTEN_COMMAND}.</>}
          done={
            <>
              <span className="font-medium">Session connected.</span>
              {props.lastSeenAt !== null && <> It last asked Stepradar for work {relativeTime(props.lastSeenAt)}.</>}
            </>
          }
        />
      ) : (
        <LiveCheck connected waiting={null} done="This backend reads mock data, so nothing asks a session. Continue when you like." />
      )}
      {props.needed && waitedLong && (
        <StillWaiting>
          <li>
            In a terminal, <Mono>claude plugin list</Mono> lists <Mono>stepradar@stepradar</Mono>. If not, run the two install commands
            above again.
          </li>
          <li>
            Claude Code said it answers for Stepradar. If it says it does not know where Stepradar answers, run <Mono>pnpm stepradar</Mono>{' '}
            again, then <Mono>/reload-plugins</Mono> in Claude Code.
          </li>
          <li>
            The terminal that runs <Mono>pnpm stepradar</Mono> is still open: the plugin talks to the backend it runs.
          </li>
        </StillWaiting>
      )}
    </StepCard>
  )
}
