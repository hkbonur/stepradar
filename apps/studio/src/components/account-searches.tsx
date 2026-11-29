import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import {
  ACCOUNT_SEARCH_LIMITS,
  LISTEN_COMMAND,
  LISTEN_COUNTS_DAYS,
  PLATFORM_LABELS,
  SITE_SEARCH_WORDS,
  plural,
  searchesProblem,
  tidySearches,
  type SitePlatform,
} from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { errorMessage } from '@/lib/errors'
import { useInbox } from '@/lib/use-inbox'
import { Button, ErrorLine, SavedNote, Textarea, type SaveState } from './ui'

/** Each query the account's site search asks now, with what it read and kept (private/accounts.ts `askedSearches`). */
export type Asked = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>['asked']

/** Where a proposal stands: none asked, Claude at work, or refused. A proposal fills the editor, so it needs no state of its own after. */
type ProposalState = { status: 'idle' } | { status: 'proposing' } | { status: 'error'; message: string }

/** The editor while it is open: its text, and what Claude's proposal said when one filled it. */
interface Editing {
  text: string
  proposed: string | null
}

/**
 * What an account searches its site for (Reddit, X, LinkedIn), a few
 * queries each hour in turn: the sponsor's name always, then the product
 * profile's queries, or the account's own once the operator writes them.
 * Each query says what it read and found over LISTEN_COUNTS_DAYS. Edit
 * opens the queries as text, one a line; Propose has Claude write them from
 * the product and what the searches found so far, into the same editor,
 * saved only when the operator saves.
 */
export function AccountSearches(props: { account: Doc<'accounts'>; site: SitePlatform; asked: Asked }) {
  const setSearches = useMutation(api.private.accounts.setSearches)
  const searchByProfile = useMutation(api.private.accounts.searchByProfile)
  const propose = useAction(api.private.accounts.proposeSearches)
  const session = useInbox()?.status.session
  // Null while the list shows.
  const [editing, setEditing] = React.useState<Editing | null>(null)
  const [save, setSave] = React.useState<SaveState>({ status: 'idle' })
  const [proposal, setProposal] = React.useState<ProposalState>({ status: 'idle' })
  const own = props.account.searches !== undefined
  // A proposal asks the session, which in real mode waits minutes for one that does not listen.
  const cannotPropose =
    session?.needed === true && !session.listening ? `Proposals come from Claude Code: run ${LISTEN_COMMAND} in it.` : null
  // What the operator writes: every query but the sponsor's name, which is always asked.
  const written = props.account.searches ?? props.asked.filter((asked) => !asked.always).map((asked) => asked.query)

  const open = (next: Editing) => {
    setEditing(next)
    setSave({ status: 'idle' })
  }
  const proposeNow = async () => {
    if (proposal.status === 'proposing') return
    setProposal({ status: 'proposing' })
    try {
      const proposed = await propose({ accountId: props.account._id })
      const count = proposed.searches.length
      open({
        text: proposed.searches.join('\n'),
        proposed: `Claude proposed ${count} ${plural(count, 'search', 'searches')} from your product${proposed.siteRead ? ' and its website' : ' (its website could not be read)'}. Change anything, then save.`,
      })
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
  const saveWritten = (text: string) =>
    void store(async () => {
      const kept = await setSearches({ accountId: props.account._id, searches: text.split('\n') })
      return kept === 0 ? 'Saved: it searches for your product’s name alone.' : `Saved ${kept} ${plural(kept, 'search', 'searches')}.`
    })

  return (
    <section aria-label="Searches" className="mt-1 border-t border-mist pt-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium text-graphite">Searches</h3>
        {editing === null && (
          <div className="flex flex-wrap items-center gap-2">
            {own && (
              <Button
                size="sm"
                variant="ghost"
                busy={save.status === 'saving'}
                onClick={() =>
                  void store(async () => {
                    await searchByProfile({ accountId: props.account._id })
                    return 'It searches by your product’s competitors and search terms again.'
                  })
                }
              >
                Use your product’s searches
              </Button>
            )}
            {cannotPropose === null && (
              <Button size="sm" variant="outline" busy={proposal.status === 'proposing'} onClick={() => void proposeNow()}>
                Propose searches
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => open({ text: written.join('\n'), proposed: null })}>
              Edit searches
            </Button>
          </div>
        )}
      </div>
      <p className="mt-0.5 text-ash">{leadWords(props.site, own)}</p>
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
      {editing === null ? (
        <AskedList asked={props.asked} />
      ) : (
        <SearchesEditor
          site={props.site}
          text={editing.text}
          onChange={(text) => {
            setEditing({ ...editing, text })
            if (save.status !== 'saving') setSave({ status: 'idle' })
          }}
          saving={save.status === 'saving'}
          error={save.status === 'error' ? save.message : null}
          onSave={() => saveWritten(editing.text)}
          onCancel={() => {
            setEditing(null)
            setSave({ status: 'idle' })
          }}
          cannotPropose={cannotPropose}
          proposing={proposal.status === 'proposing'}
          onPropose={() => void proposeNow()}
        />
      )}
    </section>
  )
}

/** What the section says the account searches for: the profile's queries, or its own as written. */
function leadWords(site: SitePlatform, own: boolean): string {
  const where = site === 'reddit' ? 'Each hour it also searches all of Reddit' : `Each hour it searches ${PLATFORM_LABELS[site]}`
  return own
    ? `${where} for a few of these in turn, as written here. Your product’s competitors and search terms in Settings no longer change them.`
    : `${where} for a few of these in turn: your product’s name, competitors and search terms, from Settings. Edit them to search ${PLATFORM_LABELS[site]} in its own words.`
}

/**
 * Each query asked now, with what it read and found over LISTEN_COUNTS_DAYS:
 * the sponsor's name and every query that read something, in the sweeps'
 * order, then the ones that read nothing, folded, so a long profile's
 * quiet queries do not bury the ones at work.
 */
function AskedList(props: { asked: Asked }) {
  const working = props.asked.filter((asked) => asked.always || asked.count.read > 0)
  const quiet = props.asked.filter((asked) => !asked.always && asked.count.read === 0)
  return (
    <div className="mt-1.5">
      <ul className="divide-y divide-mist">
        {working.map((asked) => (
          <AskedLine key={asked.query} asked={asked} />
        ))}
      </ul>
      {quiet.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer py-1 text-ash hover:text-graphite">
            {quiet.length} more read nothing in {LISTEN_COUNTS_DAYS} days
          </summary>
          <ul className="divide-y divide-mist">
            {quiet.map((asked) => (
              <AskedLine key={asked.query} asked={asked} />
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** One query, and what it read and found, or that it is the sponsor's name, always asked. */
function AskedLine(props: { asked: Asked[number] }) {
  const { query, count, always } = props.asked
  return (
    <li className="flex items-baseline justify-between gap-4 py-1">
      <span className="min-w-0 truncate font-mono text-graphite" title={query}>
        {query}
      </span>
      <span className="tabular shrink-0 text-ash">
        {always && 'always asked · '}
        {count.read} read · <span className={count.kept > 0 ? 'font-medium text-field-green-deep' : undefined}>{count.kept} found</span>
      </span>
    </li>
  )
}

/** The account's searches as text, one a line, checked as the backend checks them (shared `searchesProblem`). */
function SearchesEditor(props: {
  site: SitePlatform
  text: string
  onChange: (text: string) => void
  saving: boolean
  error: string | null
  onSave: () => void
  onCancel: () => void
  /** Why no proposal can be asked for now (no Claude session listens), said in place of the button. */
  cannotPropose: string | null
  proposing: boolean
  onPropose: () => void
}) {
  const id = React.useId()
  const lines = props.text.split('\n')
  const problem = searchesProblem(lines)
  const syntax = SITE_SEARCH_WORDS[props.site]
  return (
    <form
      className="mt-2 flex flex-col gap-1.5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (problem === null && !props.saving) props.onSave()
      }}
    >
      <label htmlFor={id} className="sr-only">
        Searches, one a line
      </label>
      <Textarea
        id={id}
        name="searches"
        value={props.text}
        onChange={(event) => props.onChange(event.target.value)}
        aria-invalid={problem !== null || props.error !== null || undefined}
        aria-describedby={`${id}-hint`}
        className="min-h-40 font-mono text-xs"
        placeholder={syntax.example}
      />
      <p id={`${id}-hint`} className="text-ash">
        One search a line, {tidySearches(lines).length} of {ACCOUNT_SEARCH_LIMITS.count}. {syntax.words} For example:{' '}
        <span className="font-mono text-graphite">{syntax.example}</span>. Your product’s name is always searched too.
      </p>
      {problem !== null && <ErrorLine>{problem}</ErrorLine>}
      {props.error !== null && <ErrorLine>{props.error}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" busy={props.saving} disabled={problem !== null}>
          Save searches
        </Button>
        {props.cannotPropose === null ? (
          <Button busy={props.proposing} onClick={props.onPropose}>
            Propose searches
          </Button>
        ) : (
          <span className="text-ash">{props.cannotPropose}</span>
        )}
        <Button variant="ghost" onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
