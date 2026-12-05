import { api } from '@stepradar/convex/_generated/api'
import { extensionSeen } from '@stepradar/shared'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { CopyCommand } from '@/components/copy-button'
import { ExtensionFolder, ExtensionPairing } from '@/components/extension-card'
import { Button, Mono, Skeleton } from '@/components/ui'
import { relativeTime } from '@/lib/format'
import { LiveCheck, QuietButton, StepCard, StillWaiting, WAITED_MS } from './setup-frame'

/**
 * Step 3, the Chrome extension, which reads Reddit and searches X and
 * LinkedIn in the operator's Chrome, and posts what they approve on Reddit:
 * load it unpacked, open its options, paste a token (its address is filled
 * in by `pnpm stepradar`), sign in to the sites, with a live check that waits
 * until it asks for work, and what to check once a token waited a while. An
 * operator who only uses forums goes on without it; Add account, which opens
 * it for a Reddit account, leaves it for later (`skipLabel`). Once the
 * extension checked in, Continue goes on even while Chrome is closed.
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
  const unheard = status !== undefined && tokenUnheard(status, props.now)
  return (
    <StepCard
      title="Add the Chrome extension"
      lead="It reads your subreddits, and searches Reddit, X and LinkedIn, in your signed-in Chrome every hour. It posts a Reddit reply only when you press Post to Reddit, and posts nothing on X or LinkedIn."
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
      <ol className="list-decimal space-y-4 pl-5 text-sm text-graphite marker:text-ash">
        <li className="space-y-2">
          <p>Open this address in Chrome (Chrome opens it only when typed or pasted), then turn on Developer mode at the top right.</p>
          <CopyCommand command="chrome://extensions" what="the address" />
        </li>
        <li className="space-y-2">
          <p>Choose Load unpacked, then this folder. On a Mac, ⌘⇧G in the folder picker takes a pasted path.</p>
          <ExtensionFolder />
        </li>
        <li>
          On the Stepradar card, choose Details, then Extension options. Stepradar’s address is filled in there; check it reads the one
          below.
        </li>
        <li className="space-y-3">
          <p>Make a token, paste it into Token in the options, and press Save.</p>
          {status === undefined && <Skeleton className="h-24" />}
          {status !== undefined && <ExtensionPairing status={status} />}
        </li>
        <li>
          In this Chrome, sign in to Reddit as the account you reply from, and to X and LinkedIn if you listen there: the extension reads as
          you.
        </li>
      </ol>
      <LiveCheck
        connected={connected}
        waiting="Waiting for the extension to check in… It asks every minute once its token is saved."
        done={
          <>
            <span className="font-medium">Extension connected.</span>
            {lastClaimAt !== null && <> It asked for work {relativeTime(lastClaimAt)}.</>}
          </>
        }
      />
      {!connected && unheard && (
        <StillWaiting>
          <li>The token in the options is the whole one made here, and you pressed Save. A newer token replaces it: paste the newest.</li>
          <li>The address in the options reads the one above, with nothing after it.</li>
          <li>
            In <Mono>chrome://extensions</Mono>, the Stepradar card shows no Errors button and is switched on; press its reload arrow.
          </li>
          <li>
            The terminal that runs <Mono>pnpm stepradar</Mono> is still open: the extension asks the backend it runs.
          </li>
        </StillWaiting>
      )}
    </StepCard>
  )
}

/** A token made at least WAITED_MS ago that the extension has not asked with since: most likely not pasted, or not saved. */
function tokenUnheard(status: FunctionReturnType<typeof api.private.extension.status>, now: number): boolean {
  if (status.tokenMadeAt === null) return false
  if (now - status.tokenMadeAt < WAITED_MS) return false
  return status.lastClaimAt === null || status.lastClaimAt < status.tokenMadeAt
}
