import { api } from '@stepradar/convex/_generated/api'
import { useAction, useQuery } from 'convex/react'
import React from 'react'
import { CopyButton } from '@/components/copy-button'
import { Button, Card, ErrorLine, Mono, Skeleton } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/** The token is in exactly one of these: none made in this visit, being made, made and shown once, or refused. */
type TokenState = { status: 'idle' } | { status: 'making' } | { status: 'made'; token: string } | { status: 'error'; message: string }

/**
 * Stepradar's Chrome extension (ADR 0009): where it calls, the token to paste
 * into it, shown once since the backend keeps only its hash, and when it last
 * asked for work, so a Reddit account that hears nothing says why.
 */
export function ExtensionCard() {
  const status = useQuery(api.private.extension.status, {})
  const createToken = useAction(api.private.extension.createToken)
  const [state, setState] = React.useState<TokenState>({ status: 'idle' })
  if (status === undefined) return <Skeleton className="h-32" />
  const make = async () => {
    setState({ status: 'making' })
    try {
      setState({ status: 'made', token: await createToken({}) })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card
      title="Chrome extension"
      description="Reads the subreddits your Reddit accounts listen in, and posts the replies you approve, in your own Chrome."
    >
      <p className="mb-4 text-sm text-graphite">
        Load <Mono>apps/extension/dist</Mono> unpacked in <Mono>chrome://extensions</Mono> (Developer mode on), then paste this address and
        a token into its options.
      </p>
      <dl className="space-y-2.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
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
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <dt className="text-ash">Last asked for work</dt>
          <dd className={status.lastClaimAt === null ? 'text-alert-amber-deep' : undefined}>
            {status.lastClaimAt === null ? 'Never' : relativeTime(status.lastClaimAt)}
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
    </Card>
  )
}
