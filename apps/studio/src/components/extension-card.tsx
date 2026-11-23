import { api } from '@stepradar/convex/_generated/api'
import { useAction, useQuery } from 'convex/react'
import React from 'react'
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
    <Card title="Extension" description="Reads the subreddits your Reddit accounts listen in, in your own Chrome.">
      <dl className="space-y-2 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ash">Address</dt>
          <dd>{status.address === null ? 'Unknown' : <Mono>{status.address}</Mono>}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-ash">Last asked for work</dt>
          <dd className={status.lastClaimAt === null ? 'text-alert-amber-deep' : undefined}>
            {status.lastClaimAt === null ? 'Never' : relativeTime(status.lastClaimAt)}
          </dd>
        </div>
      </dl>
      {state.status === 'made' && (
        <div className="mt-4 space-y-2">
          <Mono className="block rounded-md bg-paper-tint p-2 break-all">{state.token}</Mono>
          <p className="text-xs text-ash">
            Paste it into the extension’s options now: Stepradar keeps only its hash and cannot show it again.
          </p>
          <Button size="sm" onClick={() => void navigator.clipboard.writeText(state.token)}>
            Copy
          </Button>
        </div>
      )}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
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
