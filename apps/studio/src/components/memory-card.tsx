import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { MEMORY_TEXT_MAX, memoryTextProblem, type MemoryKind } from '@stepradar/shared'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, Card, ErrorLine, Input, SavedNote, type SaveState, Skeleton } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'

/** Every rule and fact of the account, newest first (private.memory.list). */
type Entry = NonNullable<FunctionReturnType<typeof api.private.memory.list>>[number]

const KIND_LABELS: Record<MemoryKind, string> = { rule: 'Rule', fact: 'Fact' }

/**
 * The account's rules and facts (CONTEXT.md, Memory): what the writer reads
 * before every reply and every message to a switcher. Add one, or remove
 * one, which is gone; a polite line says what each did.
 */
export function MemoryCard(props: { accountId: Id<'accounts'> }) {
  const entries = useQuery(api.private.memory.list, { accountId: props.accountId })
  const [said, setSaid] = React.useState<string | null>(null)
  return (
    <Card
      title="Rules and facts"
      count={entries?.length}
      description="What the writer reads before every reply and every message to a switcher."
    >
      <AddForm accountId={props.accountId} onAdded={(kind) => setSaid(`Added the ${kind}.`)} />
      <div aria-live="polite" className="mt-2 empty:mt-0">
        {said !== null && <SavedNote>{said}</SavedNote>}
      </div>
      {entries === undefined && <Skeleton className="mt-4 h-24" />}
      {entries !== undefined && entries !== null && entries.length === 0 && (
        <p className="mt-4 text-sm text-ash">No rule or fact yet. The writer keeps to the tone alone.</p>
      )}
      {entries !== undefined && entries !== null && entries.length > 0 && (
        <ul className="mt-4 divide-y divide-mist border-t border-mist">
          {entries.map((entry) => (
            <EntryRow key={entry._id} entry={entry} onRemoved={() => setSaid(`Removed the ${entry.kind}.`)} />
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Add a rule or a fact. The same words already kept are refused. */
function AddForm(props: { accountId: Id<'accounts'>; onAdded: (kind: MemoryKind) => void }) {
  const add = useMutation(api.private.memory.add)
  const [kind, setKind] = React.useState<MemoryKind>('rule')
  const [text, setText] = React.useState('')
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  const kindId = React.useId()
  const textId = React.useId()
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
      props.onAdded(kind)
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <div className="grid gap-3 sm:grid-cols-[7rem_1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={kindId} className="text-xs font-medium text-graphite">
            Kind
          </label>
          <select
            id={kindId}
            name="kind"
            className="field"
            value={kind}
            onChange={(event) => setKind(event.target.value === 'fact' ? 'fact' : 'rule')}
          >
            <option value="rule">Rule</option>
            <option value="fact">Fact</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={textId} className="text-xs font-medium text-graphite">
            {kind === 'rule' ? 'What the writer must always or never do' : 'What the account should know'}
          </label>
          <Input
            id={textId}
            name="text"
            value={text}
            aria-describedby={`${textId}-count`}
            aria-invalid={state.status === 'error' || undefined}
            placeholder={kind === 'rule' ? 'Never say "guys".' : 'Most readers run n8n self-hosted.'}
            onChange={(event) => {
              setText(event.target.value)
              // The refusal was about the words sent; new words make it stale.
              if (state.status === 'error') setState({ status: 'idle' })
            }}
          />
        </div>
        <Button type="submit" variant="primary" busy={state.status === 'saving'}>
          Add
        </Button>
      </div>
      <p id={`${textId}-count`} className="mt-1.5 text-xs text-ash">
        <span className="tabular">
          {text.trim().length} / {MEMORY_TEXT_MAX}
        </span>
        . Kept until you remove it.
      </p>
      {state.status === 'error' && (
        <div className="mt-2">
          <ErrorLine>{state.message}</ErrorLine>
        </div>
      )}
    </form>
  )
}

/** One rule or fact: its kind, its words and its date, and Remove, with no confirm step: the operator can add it again. */
function EntryRow(props: { entry: Entry; onRemoved: () => void }) {
  const remove = useMutation(api.private.memory.remove)
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  const entry = props.entry
  const click = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await remove({ memoryId: entry._id })
      props.onRemoved()
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <li className="flex items-start gap-3 py-3 text-sm">
      <span className="mt-px w-10 shrink-0 text-xs font-semibold text-graphite">{KIND_LABELS[entry.kind]}</span>
      <div className="min-w-0 flex-1">
        <p>{entry.text}</p>
        <p className="mt-0.5 text-[11px] text-ash">{formatDate(entry.createdAt)}</p>
        {state.status === 'error' && (
          <div className="mt-1">
            <ErrorLine>{state.message}</ErrorLine>
          </div>
        )}
      </div>
      <Button size="sm" variant="ghost" busy={state.status === 'saving'} onClick={() => void click()}>
        Remove<span className="sr-only"> the {entry.kind}</span>
      </Button>
    </li>
  )
}
