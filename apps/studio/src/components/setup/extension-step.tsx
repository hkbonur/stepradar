import { api } from '@stepradar/convex/_generated/api'
import { extensionSeen } from '@stepradar/shared'
import { useQuery } from 'convex/react'
import { CopyCommand } from '@/components/copy-button'
import { EXTENSION_FOLDER, ExtensionPairing } from '@/components/extension-card'
import { Button, Mono, Skeleton } from '@/components/ui'
import { relativeTime } from '@/lib/format'
import { LiveCheck, QuietButton, StepCard } from './setup-frame'

/**
 * Step 3, the Chrome extension, which reads Reddit and posts what the
 * operator approves there: load it unpacked, then paste the address and a
 * token into its options, with a live check that waits until it asks for
 * work. An operator who only uses forums goes on without it; Add account,
 * which opens it for a Reddit account, leaves it for later (`skipLabel`).
 * Once the extension checked in, Continue goes on even while Chrome is closed.
 */
export function ExtensionStep(props: {
  done: boolean
  now: number
  /** What going on without it is called: "I only use forums" in the first run. */
  skipLabel: string
  onBack?: () => void
  onDone: () => void
  onSkip: () => void
}) {
  const status = useQuery(api.private.extension.status, {})
  const lastClaimAt = status?.lastClaimAt ?? null
  const connected = extensionSeen(lastClaimAt, props.now)
  return (
    <StepCard
      title="Add the Chrome extension"
      lead="It reads your subreddits in your signed-in Chrome every hour, and posts a reply only when you press Post to Reddit."
      onBack={props.onBack}
      actions={
        <>
          {!props.done && <QuietButton onClick={props.onSkip}>{props.skipLabel}</QuietButton>}
          <Button variant="primary" disabled={!props.done} onClick={props.onDone}>
            Continue
          </Button>
        </>
      }
    >
      <ol className="list-decimal space-y-2.5 pl-5 text-sm text-graphite marker:text-ash">
        <li>
          Open <Mono>chrome://extensions</Mono> and turn on Developer mode.
        </li>
        <li className="space-y-2">
          <p>Choose Load unpacked, then this folder. On a Mac, ⌘⇧G in the folder picker takes a pasted path.</p>
          <CopyCommand command={EXTENSION_FOLDER} what="the folder" />
        </li>
        <li>Make a token, then paste it with this address into the extension’s options.</li>
      </ol>
      {status === undefined && <Skeleton className="h-24" />}
      {status !== undefined && <ExtensionPairing status={status} />}
      <LiveCheck
        connected={connected}
        waiting="Waiting for the extension to check in…"
        done={
          <>
            <span className="font-medium">Extension connected.</span>
            {lastClaimAt !== null && <> It asked for work {relativeTime(lastClaimAt)}.</>}
          </>
        }
      />
    </StepCard>
  )
}
