import { api } from '@stepradar/convex/_generated/api'
import { DAY_MS, POINTERS, plural } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Card } from './ui'

type Pointer = FunctionReturnType<typeof api.private.pointers.list>[number]
type Tab = 'new' | 'contacted' | 'segments'

const TITLE = 'Where your results point'

/**
 * The pointers (CONTEXT.md, "Pointer"; ADR 0022, decision 5) on the inbox:
 * where the operator's own marks say their time goes, a sentence each with
 * the one place to act on it. A card on the quiet inbox, a section at the
 * foot of the list while items wait; nothing while there is none.
 */
export function Pointers(props: { now: number; as: 'card' | 'section' }) {
  // What counts as long ago moves by the day, so the query's argument does too.
  const pointers = useQuery(api.private.pointers.list, { now: props.now - (props.now % DAY_MS) })
  if (pointers === undefined || pointers.length === 0) return null
  const lines = (
    <ul className="flex flex-col gap-2.5 text-[13px] text-graphite">
      {pointers.map((pointer) => {
        const { words, tab, action } = said(pointer)
        return (
          <li key={pointer.kind === 'answers' || pointer.kind === 'silent' ? `${pointer.kind}-${pointer.segmentId}` : pointer.kind}>
            {words}{' '}
            <Link
              to="/prospects"
              search={{ tab }}
              className="font-medium text-ink underline decoration-fog underline-offset-2 outline-none hover:decoration-ash focus-visible:ring-2 focus-visible:ring-focus"
            >
              {action}
            </Link>
          </li>
        )
      })}
    </ul>
  )
  if (props.as === 'card') return <Card title={TITLE}>{lines}</Card>
  return (
    <section aria-label={TITLE} className="mt-auto border-t border-mist px-3 pt-3 pb-2">
      <h2 aria-hidden className="eyebrow pb-1.5">
        {TITLE}
      </h2>
      {lines}
    </section>
  )
}

/** A pointer in a sentence, with the Prospects tab that acts on it and what the link there says. */
function said(pointer: Pointer): { words: string; tab: Tab; action: string } {
  const longAgo = `over ${POINTERS.unheardDays} days ago`
  switch (pointer.kind) {
    case 'answers': {
      const { wroteBack, writtenTo, signedUp, waiting } = pointer.results
      const heard = `${pointer.who}: ${wroteBack} of the ${writtenTo} you wrote to wrote back${signedUp > 0 ? `, ${signedUp} signed up` : ''}.`
      if (waiting === 0) return { words: `${heard} Find more of them.`, tab: 'segments', action: 'Open its segment' }
      return { words: `${heard} ${waiting} more ${plural(waiting, 'waits', 'wait')} for a message.`, tab: 'new', action: 'Write to them' }
    }
    case 'unheard':
      return {
        words: `${pointer.count} ${plural(pointer.count, 'prospect', 'prospects')} you wrote to ${longAgo} ${plural(pointer.count, 'has', 'have')} nothing marked. Mark what you heard, or let ${plural(pointer.count, 'it', 'them')} go.`,
        tab: 'contacted',
        action: 'Open Written to',
      }
    case 'silent':
      return {
        words: `${pointer.who}: none of the ${pointer.writtenTo} you wrote to ${longAgo} wrote back. Change how it opens, or talk another kind through with Claude.`,
        tab: 'segments',
        action: 'Open its segment',
      }
    case 'no_segment':
      if (pointer.proposed === 0)
        return {
          words: 'No segment is kept, so no prospects are searched for. Talk through who to write to with Claude.',
          tab: 'segments',
          action: 'Find segments',
        }
      return {
        words: `No segment is kept, so no prospects are searched for. ${pointer.proposed} proposed ${plural(pointer.proposed, 'segment waits', 'segments wait')} for you to keep or talk through.`,
        tab: 'segments',
        action: 'Open the proposed segments',
      }
  }
}
