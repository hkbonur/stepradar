import { api } from '@stepradar/convex/_generated/api'
import { useAction, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { extensionSeen } from '@stepradar/shared'
import { CopyButton, CopyCommand } from '@/components/copy-button'
import { extensionTone } from '@/components/health'
import { Button, Card, Collapsible, ErrorLine, Mono, Skeleton, StatusLine } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'
import { SETTINGS_ANCHORS } from '@/lib/settings-anchors'
import { EXTENSION_FOLDER } from '@/lib/plugin-install'
import { useInbox } from '@/lib/use-inbox'
import { useNow } from '@/lib/use-now'

/** The extension as the backend reports it: whether a token was made, when it last asked for work, and where it calls. */
type ExtensionStatus = FunctionReturnType<typeof api.private.extension.status>

/** The token is in exactly one of these: none made in this visit, being made, made and shown once, or refused. */
type TokenState = { status: 'idle' } | { status: 'making' } | { status: 'made'; token: string } | { status: 'error'; message: string }

/**
 * Stepradar's Chrome extension (ADR 0009), as Settings shows it: when it
 * last asked for work, so a Reddit account that hears nothing says why, then
 * how to load it, where it calls and its token (`ExtensionPairing`), folded
 * while it asks for work.
 */
export function ExtensionCard() {
  const status = useQuery(api.private.extension.status, {})
  const inbox = useInbox()
  const now = useNow(60_000)
  return (
    <Card
      id={SETTINGS_ANCHORS.extension}
      title="Chrome extension"
      description="Reads the subreddits your Reddit accounts listen in, searches Reddit, X and LinkedIn, and posts the Reddit replies you approve, in your own Chrome."
    >
      {(status === undefined || inbox === undefined) && <Skeleton className="h-24" />}
      {status !== undefined && inbox !== undefined && (
        <div className="space-y-4">
          {/* As the sidebar's line reads it, so the two never disagree. */}
          <StatusLine tone={extensionTone(inbox.status.extension, now)}>
            {inbox.status.extension.lastSeenAt === null ? (
              'It has never asked for work.'
            ) : (
              <>
                Last asked for work <span className="text-ash">{relativeTime(inbox.status.extension.lastSeenAt)}</span>.
              </>
            )}
          </StatusLine>
          <div className="border-t border-mist pt-3">
            <Collapsible summary="Load it and pair it" defaultOpen={!extensionSeen(inbox.status.extension.lastSeenAt, now)}>
              <div className="space-y-4 pt-2 text-sm text-graphite">
                <div className="space-y-2">
                  <p>
                    In <Mono>chrome://extensions</Mono>, turn on Developer mode, choose Load unpacked and pick this folder, then paste this
                    address and a token into its options.
                  </p>
                  <ExtensionFolder />
                </div>
                <ExtensionPairing status={status} />
              </div>
            </Collapsible>
          </div>
        </div>
      )}
    </Card>
  )
}

/**
 * What the operator pastes into the extension's options: the address it
 * calls, with Copy, and a token, shown once since the backend keeps only its
 * hash.
 */
export function ExtensionPairing(props: { status: ExtensionStatus }) {
  const createToken = useAction(api.private.extension.createToken)
  const [state, setState] = React.useState<TokenState>({ status: 'idle' })
  const { status } = props
  const make = async () => {
    setState({ status: 'making' })
    try {
      setState({ status: 'made', token: await createToken({}) })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <div>
      <dl className="space-y-2.5 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <dt className="text-ash">Address</dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2">
            {status.address === null ? (
              <span className="text-alert-amber-deep">Unknown</span>
            ) : (
              <>
                <Mono className="break-all">{status.address}</Mono>
                <CopyButton text={status.address} what="the address" />
              </>
            )}
          </dd>
        </div>
      </dl>
      {state.status === 'made' && (
        <div className="mt-4 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Mono className="block min-w-0 flex-1 basis-64 rounded-md bg-paper-tint p-2 break-all">{state.token}</Mono>
            <CopyButton text={state.token} what="the token" />
          </div>
          <p className="text-xs text-ash">
            Paste it into the extension’s options now: Stepradar keeps only its hash and cannot show it again.
          </p>
        </div>
      )}
      {state.status === 'error' && (
        <div className="mt-4">
          <ErrorLine>{state.message}</ErrorLine>
        </div>
      )}
      {state.status !== 'made' && (
        <Button className="mt-4" busy={state.status === 'making'} onClick={() => void make()}>
          {status.tokenMadeAt === null ? 'Make a token' : 'Make a new token'}
        </Button>
      )}
      {status.tokenMadeAt !== null && state.status !== 'made' && (
        <p className="mt-2 text-xs text-ash">
          A new token replaces the one made {relativeTime(status.tokenMadeAt)}: paste it into the extension again.
        </p>
      )}
    </div>
  )
}

/** The folder to pick in Load unpacked: its full path with Copy, or where it is when the studio knows no folder. */
export function ExtensionFolder() {
  if (EXTENSION_FOLDER === null) {
    return (
      <p>
        It is <Mono>apps/extension/dist</Mono> in the folder Stepradar is in.
      </p>
    )
  }
  return <CopyCommand command={EXTENSION_FOLDER} what="the folder" />
}
