import { api } from '@stepradar/convex/_generated/api'
import { useQuery } from 'convex/react'
import { ExtensionPairing } from '@/components/extension-card'
import { Button, Mono, Skeleton } from '@/components/ui'
import { relativeTime } from '@/lib/format'
import { LiveCheck, QuietButton, StepCard } from './setup-frame'

/** How long ago the extension may have asked for work and still count as connected: it asks every minute while Chrome runs. */
const EXTENSION_CONNECTED_MS = 15 * 60_000

/**
 * Step 3, the Chrome extension, which reads Reddit and posts what the
 * operator approves there: load it unpacked, then paste the address and a
 * token into its options, with a live check that waits until it asks for
 * work. An operator who only uses forums goes on without it.
 */
export function ExtensionStep(props: { now: number; onBack?: () => void; onDone: () => void; onSkip: () => void }) {
  const status = useQuery(api.private.extension.status, {})
  const lastClaimAt = status?.lastClaimAt ?? null
  const connected = lastClaimAt !== null && props.now - lastClaimAt <= EXTENSION_CONNECTED_MS
  return (
    <StepCard
      title="Add the Chrome extension"
      lead="It reads your subreddits in your signed-in Chrome every hour, and posts a reply only when you press Post to Reddit."
      onBack={props.onBack}
      actions={
        <>
          {!connected && <QuietButton onClick={props.onSkip}>I only use forums</QuietButton>}
          <Button variant="primary" disabled={!connected} onClick={props.onDone}>
            Continue
          </Button>
        </>
      }
    >
      <ol className="list-decimal space-y-2.5 pl-5 text-sm text-graphite marker:text-ash">
        <li>
          Open <Mono>chrome://extensions</Mono> and turn on Developer mode.
        </li>
        <li>
          Choose Load unpacked, then the folder <Mono>apps/extension/dist</Mono> in the folder Stepradar is in.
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
