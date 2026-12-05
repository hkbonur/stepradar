import { LISTEN_COMMAND, plural } from '@stepradar/shared'
import React from 'react'
import { errorMessage } from '@/lib/errors'
import { useInbox } from '@/lib/use-inbox'
import { Button, ErrorLine, SavedNote, Textarea, type SaveState } from './ui'

/**
 * A list of searches edited as text, one a line, with Claude's proposal
 * filling the same editor and nothing saved until the operator saves: an
 * account's searches of its site (account-searches.tsx) and the workspace's
 * backlink searches (routes/backlinks.tsx).
 */

/** Where a proposal stands: none asked, Claude at work, or refused. A proposal fills the editor, so it needs no state of its own after. */
type ProposalState = { status: 'idle' } | { status: 'proposing' } | { status: 'error'; message: string }

/** The editor while it is open: its text, and what Claude's proposal said when one filled it. */
interface Editing {
  text: string
  proposed: string | null
}

/** What a proposal action returns: the searches, and whether the product's website was read for them. */
interface Proposal {
  searches: string[]
  siteRead: boolean
}

/**
 * The editing state the searches' sections share: the open editor, the
 * last save and the last proposal, and why no proposal can be asked for now
 * (a proposal asks the session, which in real mode waits minutes for one
 * that does not listen).
 */
export function useSearchesEditing(props: { propose: () => Promise<Proposal>; noun: { one: string; many: string } }) {
  const session = useInbox()?.status.session
  // Null while the list shows.
  const [editing, setEditing] = React.useState<Editing | null>(null)
  const [save, setSave] = React.useState<SaveState>({ status: 'idle' })
  const [proposal, setProposal] = React.useState<ProposalState>({ status: 'idle' })
  const cannotPropose =
    session?.needed === true && !session.listening ? `Proposals come from Claude Code: run ${LISTEN_COMMAND} in it.` : null

  const open = (text: string, proposed: string | null = null) => {
    setEditing({ text, proposed })
    setSave({ status: 'idle' })
  }
  const propose = async () => {
    if (proposal.status === 'proposing') return
    setProposal({ status: 'proposing' })
    try {
      const proposed = await props.propose()
      const count = proposed.searches.length
      open(
        proposed.searches.join('\n'),
        `Claude proposed ${count} ${plural(count, props.noun.one, props.noun.many)} from your product${proposed.siteRead ? ' and its website' : ' (its website could not be read)'}. Change anything, then save.`
      )
      setProposal({ status: 'idle' })
    } catch (caught) {
      setProposal({ status: 'error', message: errorMessage(caught) })
    }
  }
  /** Runs one save, which says in words what it kept, and closes the editor once it went through. */
  const store = async (run: () => Promise<string>) => {
    if (save.status === 'saving') return
    setSave({ status: 'saving' })
    try {
      const message = await run()
      setEditing(null)
      setSave({ status: 'saved', message })
    } catch (caught) {
      setSave({ status: 'error', message: errorMessage(caught) })
    }
  }
  const change = (text: string) => {
    if (editing === null) return
    setEditing({ ...editing, text })
    if (save.status !== 'saving') setSave({ status: 'idle' })
  }
  const cancel = () => {
    setEditing(null)
    setSave({ status: 'idle' })
  }
  return { editing, save, proposal, cannotPropose, open, propose, store, change, cancel }
}

export type SearchesEditing = ReturnType<typeof useSearchesEditing>

/** What the last proposal or save said, in a polite live region: Claude at work, a refusal, what was saved, or what the proposal filled in. */
export function EditingNotes(props: { editing: SearchesEditing }) {
  const { proposal, save, editing } = props.editing
  return (
    <div aria-live="polite" className="empty:hidden">
      {proposal.status === 'proposing' && <p className="mt-1.5 text-ash">Claude is reading your product…</p>}
      {proposal.status === 'error' && <ErrorLine>{proposal.message}</ErrorLine>}
      {save.status === 'saved' && (
        <p className="mt-1.5">
          <SavedNote>{save.message}</SavedNote>
        </p>
      )}
      {editing !== null && editing.proposed !== null && <p className="mt-1.5 text-graphite">{editing.proposed}</p>}
    </div>
  )
}

/** The searches as text, one a line, checked as the backend checks them (`problem`), with Save, Propose and Cancel. */
export function SearchesEditor(props: {
  editing: SearchesEditing
  /** The text the editor holds; only shown while it is open. */
  text: string
  /** The textarea's name for a screen reader, such as "Searches, one a line". */
  label: string
  placeholder: string
  /** What the backend would refuse the text with, in its own words; null while it takes it. */
  problem: string | null
  hint: React.ReactNode
  saveLabel: string
  proposeLabel: string
  onSave: () => void
}) {
  const id = React.useId()
  const { save, proposal, cannotPropose, propose, change, cancel } = props.editing
  const saving = save.status === 'saving'
  return (
    <form
      className="mt-2 flex flex-col gap-1.5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (props.problem === null && !saving) props.onSave()
      }}
    >
      <label htmlFor={id} className="sr-only">
        {props.label}
      </label>
      <Textarea
        id={id}
        name="searches"
        value={props.text}
        onChange={(event) => change(event.target.value)}
        aria-invalid={props.problem !== null || save.status === 'error' || undefined}
        aria-describedby={`${id}-hint`}
        className="min-h-40 font-mono text-xs"
        placeholder={props.placeholder}
      />
      <p id={`${id}-hint`} className="text-ash">
        {props.hint}
      </p>
      {props.problem !== null && <ErrorLine>{props.problem}</ErrorLine>}
      {save.status === 'error' && <ErrorLine>{save.message}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" busy={saving} disabled={props.problem !== null}>
          {props.saveLabel}
        </Button>
        {cannotPropose === null ? (
          <Button busy={proposal.status === 'proposing'} onClick={() => void propose()}>
            {props.proposeLabel}
          </Button>
        ) : (
          <span className="text-ash">{cannotPropose}</span>
        )}
        <Button variant="ghost" onClick={cancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
