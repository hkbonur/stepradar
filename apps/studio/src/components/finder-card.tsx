import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { communityLabel } from '@stepradar/shared'
import { useAction } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, Card, CardList, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { plural } from '@/lib/format'

type Found = FunctionReturnType<typeof api.private.finder.find>
type FoundPlace = Found['places'][number]

/**
 * Where customers ask (ADR 0008): on request, the community finder asks the
 * product profile's queries on Reddit and the open web, and lists the places
 * where the classifier read customers asking, most first, with a few of
 * their threads. It reads titles and snippets only, so the counts say where
 * to look. A subreddit the account does not listen in yet is met by pasting
 * one of its threads on the replies page. Without an account (the setup,
 * before any exists) it reads for the product alone, so the accounts are
 * made where the customers ask.
 */
export function FinderCard(props: { accountId?: Id<'accounts'>; description?: string }) {
  const find = useAction(api.private.finder.find)
  const [state, setState] = React.useState<
    { status: 'idle' } | { status: 'finding' } | { status: 'found'; found: Found } | { status: 'error'; message: string }
  >({ status: 'idle' })
  const run = async () => {
    if (state.status === 'finding') return
    setState({ status: 'finding' })
    try {
      setState({ status: 'found', found: await find(props.accountId === undefined ? {} : { accountId: props.accountId }) })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card
      title="Where customers ask"
      description={props.description ?? "From the web search's titles and snippets: where to look, not whom to answer."}
      actions={
        <Button size="sm" busy={state.status === 'finding'} onClick={() => void run()}>
          {state.status === 'found' ? 'Find again' : 'Find'}
        </Button>
      }
      flush={state.status === 'found' && state.found.places.length > 0}
    >
      <div aria-live="polite">
        {state.status === 'idle' && (
          <p className="text-sm text-graphite">
            Asks your product profile's queries on Reddit and the open web, at most twenty searches, and ranks the places where people asked
            for what your product does.
          </p>
        )}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
        {state.status === 'found' && state.found.places.length === 0 && (
          <p className="text-sm text-graphite">
            {state.found.read} {plural(state.found.read, 'thread', 'threads')} read, and none with a customer in it. Add competitors and
            search terms to the product profile, then find again.
          </p>
        )}
        {state.status === 'found' && state.found.places.length > 0 && (
          <CardList>
            {state.found.places.map((row) => (
              <li key={placeKey(row)}>
                <PlaceRow row={row} />
              </li>
            ))}
          </CardList>
        )}
      </div>
    </Card>
  )
}

function placeKey(row: FoundPlace): string {
  return row.place.kind === 'subreddit' ? `r/${row.place.name}` : row.place.host
}

/** One place: its name linked, how many customers asked there of how many threads found, and up to three of their threads. */
function PlaceRow(props: { row: FoundPlace }) {
  const { row } = props
  const name = row.place.kind === 'subreddit' ? communityLabel('reddit', row.place.name) : row.place.host
  const url = row.place.kind === 'subreddit' ? `https://www.reddit.com/r/${row.place.name}/` : `https://${row.place.host}/`
  return (
    <div className="space-y-1.5">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <a href={url} target="_blank" rel="noreferrer" className="font-medium underline decoration-fog hover:decoration-ink">
          {name}
        </a>
        <span className="text-xs text-ash">
          <span className="tabular">{row.customers}</span> {plural(row.customers, 'customer', 'customers')} asking of{' '}
          <span className="tabular">{row.found}</span> {plural(row.found, 'thread', 'threads')}
          {row.listening && ' · you listen here'}
        </span>
      </p>
      <ul className="space-y-0.5 text-xs">
        {row.examples.map((example) => (
          <li key={example.url} className="truncate">
            <a href={example.url} target="_blank" rel="noreferrer" className="text-graphite underline decoration-fog hover:text-ink">
              {example.title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
