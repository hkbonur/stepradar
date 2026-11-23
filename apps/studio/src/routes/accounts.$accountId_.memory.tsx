import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { MEMORY_TEXT_MAX, memoryTextProblem, type MemoryKind } from '@stepradar/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { AccountFrame } from '@/components/account-frame'
import { Button, Card, CardList, Collapsible, ErrorLine, Field, type FormState, Input, Skeleton } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'

// `$accountId_`: the same /accounts/:id/memory address, outside the account page's route, like the replies page. The account
// page renders no outlet, so a route nested under it would show the account page and never this one.
export const Route = createFileRoute('/accounts/$accountId_/memory')({ component: RulesAndFactsPage })

/** Every rule and fact of the account, active and retired, newest first (private.memory.list). */
type Entry = NonNullable<FunctionReturnType<typeof api.private.memory.list>>[number]

/** The page's sections: the rules the writer never breaks, then the facts it knows. */
const SECTIONS: { kind: MemoryKind; title: string; empty: string }[] = [
  { kind: 'rule', title: 'Rules', empty: 'No rules. Add one above.' },
  { kind: 'fact', title: 'Facts', empty: 'No facts. Add one above.' },
]

/**
 * An account's rules and facts (DESIGN.md, Memory page): the one list the
 * writer reads before every reply and every message to a switcher, written
 * by the operator, in the account's frame, one card per kind. Forgotten
 * entries stay under Earlier, so the page shows what the account once kept
 * to.
 */
function RulesAndFactsPage() {
  const params = Route.useParams()
  const accountId = params.accountId as Id<'accounts'>
  const entries = useQuery(api.private.memory.list, { accountId })
  return (
    <AccountFrame
      accountId={accountId}
      tab="memory"
      lead={<span className="text-ash">What the writer reads before every reply and every message to a switcher.</span>}
    >
      {entries === undefined && <Skeleton className="h-96 rounded-xl" />}
      {entries === null && <p className="text-ash">This account does not exist.</p>}
      {entries != null && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-6">
            <RememberForm accountId={accountId} />
          </div>
          <div className="min-w-0 space-y-6">
            {SECTIONS.map((section) => (
              <MemorySection
                key={section.kind}
                title={section.title}
                empty={section.empty}
                entries={entries.filter((entry) => entry.kind === section.kind)}
              />
            ))}
          </div>
        </div>
      )}
    </AccountFrame>
  )
}

/** Add a rule or a fact. The same words already kept are refused. */
function RememberForm(props: { accountId: Id<'accounts'> }) {
  const add = useMutation(api.private.memory.add)
  const [kind, setKind] = React.useState<MemoryKind>('rule')
  const [text, setText] = React.useState('')
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (state.status === 'saving') return
    const problem = memoryTextProblem(text)
    if (problem !== null) {
      setState({ status: 'error', message: problem })
      return
    }
    setState({ status: 'saving' })
    try {
      await add({ accountId: props.accountId, kind, text })
      setText('')
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card title="Add" description="A rule the writer keeps to, or a fact it should know.">
      <form onSubmit={(event) => void submit(event)} className="grid gap-3 sm:grid-cols-[7rem_1fr_auto] sm:items-end">
        <Field label="Kind">
          <select name="kind" className="field" value={kind} onChange={(event) => setKind(event.target.value === 'fact' ? 'fact' : 'rule')}>
            <option value="rule">Rule</option>
            <option value="fact">Fact</option>
          </select>
        </Field>
        <Field label={kind === 'rule' ? 'What the writer must always or never do' : 'What the account should know'}>
          <Input
            name="text"
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              // The refusal was about the words sent; new words make it stale.
              if (state.status === 'error') setState({ status: 'idle' })
            }}
            placeholder={kind === 'rule' ? 'Never say "guys".' : 'Most readers run n8n self-hosted.'}
            aria-describedby="remember-count"
          />
        </Field>
        <Button type="submit" variant="primary" busy={state.status === 'saving'}>
          Add
        </Button>
      </form>
      <p id="remember-count" className="mt-1.5 text-xs text-ash">
        <span className="tabular">
          {text.trim().length} / {MEMORY_TEXT_MAX}
        </span>
        . Kept until you forget it.
      </p>
      {state.status === 'error' && (
        <div className="mt-2">
          <ErrorLine>{state.message}</ErrorLine>
        </div>
      )}
    </Card>
  )
}

/** One kind: the entries in force, newest first, then the forgotten ones under Earlier. */
function MemorySection(props: { title: string; empty: string; entries: Entry[] }) {
  const active = props.entries.filter((entry) => entry.status === 'active')
  const earlier = props.entries.filter((entry) => entry.status !== 'active')
  return (
    <Card title={props.title} count={active.length} flush>
      {active.length === 0 && <p className="card-x py-4 text-sm text-ash">{props.empty}</p>}
      {active.length > 0 && (
        <CardList>
          {active.map((entry) => (
            <EntryRow key={entry._id} entry={entry} />
          ))}
        </CardList>
      )}
      {earlier.length > 0 && (
        <Collapsible summary="Earlier" count={earlier.length} inset className="border-t border-mist">
          <CardList>
            {earlier.map((entry) => (
              <EntryRow key={entry._id} entry={entry} />
            ))}
          </CardList>
        </Collapsible>
      )}
    </Card>
  )
}

function EntryRow(props: { entry: Entry }) {
  const entry = props.entry
  return (
    <li className="flex items-start gap-3 text-sm">
      <div className="min-w-0 flex-1">
        <p>{entry.text}</p>
        <p className="mt-0.5 text-[11px] text-ash">
          {formatDate(entry.createdAt)}
          {entry.retiredAt !== undefined && ` · forgotten ${formatDate(entry.retiredAt)}`}
        </p>
      </div>
      {entry.status === 'active' && <ForgetButton memoryId={entry._id} />}
    </li>
  )
}

/**
 * Forget a rule or a fact. The entry moves to Earlier, so the click needs no
 * confirm step: the operator can add it again. A refusal shows beside the
 * button.
 */
function ForgetButton(props: { memoryId: Id<'memories'> }) {
  const retire = useMutation(api.private.memory.retire)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const click = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await retire({ memoryId: props.memoryId })
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button size="sm" variant="ghost" busy={state.status === 'saving'} onClick={() => void click()}>
        Forget
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}
