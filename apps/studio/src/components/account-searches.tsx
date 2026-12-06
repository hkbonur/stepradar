import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import {
  ACCOUNT_SEARCH_LIMITS,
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
import { Button, Collapsible } from './ui'
import { EditingNotes, SearchesEditor, useSearchesEditing } from './searches-editor'

/** Each query the account's site search asks now, with what it read and kept (private/accounts.ts `askedSearches`). */
export type Asked = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>['asked']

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
  const proposeSearches = useAction(api.private.accounts.proposeSearches)
  const edit = useSearchesEditing({
    propose: () => proposeSearches({ accountId: props.account._id }),
    noun: { one: 'search', many: 'searches' },
  })
  const { editing, save, proposal, cannotPropose } = edit
  const own = props.account.searches !== undefined
  // What the operator writes: every query but the sponsor's name, which is always asked.
  const written = props.account.searches ?? props.asked.filter((asked) => !asked.always).map((asked) => asked.query)
  const syntax = SITE_SEARCH_WORDS[props.site]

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
                  void edit.store(async () => {
                    await searchByProfile({ accountId: props.account._id })
                    return 'It searches by your product’s competitors and search terms again.'
                  })
                }
              >
                Use your product’s searches
              </Button>
            )}
            {cannotPropose === null && (
              <Button size="sm" variant="outline" busy={proposal.status === 'proposing'} onClick={() => void edit.propose()}>
                Propose searches
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => edit.open(written.join('\n'))}>
              Edit searches
            </Button>
          </div>
        )}
      </div>
      <p className="mt-0.5 text-ash">{leadWords(props.site, own)}</p>
      <EditingNotes editing={edit} />
      {editing === null ? (
        <AskedList asked={props.asked} />
      ) : (
        <SearchesEditor
          editing={edit}
          text={editing.text}
          label="Searches, one a line"
          placeholder={syntax.example}
          problem={searchesProblem(editing.text.split('\n'))}
          hint={
            <>
              One search a line, {tidySearches(editing.text.split('\n')).length} of {ACCOUNT_SEARCH_LIMITS.count}. {syntax.words} For
              example: <span className="font-mono text-graphite">{syntax.example}</span>. Your product’s name is always searched too.
            </>
          }
          saveLabel="Save searches"
          proposeLabel="Propose searches"
          onSave={() =>
            void edit.store(async () => {
              const kept = await setSearches({ accountId: props.account._id, searches: editing.text.split('\n') })
              return kept === 0
                ? 'Saved: it searches for your product’s name alone.'
                : `Saved ${kept} ${plural(kept, 'search', 'searches')}.`
            })
          }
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
  const found = props.asked.reduce((sum, asked) => sum + asked.count.kept, 0)
  // Measures sit one fold away: the fold says how many searches run and what they found.
  return (
    <div className="mt-1.5">
      <Collapsible summary="What each search read" count={props.asked.length} meta={`${found} found in ${LISTEN_COUNTS_DAYS} days`}>
        <ul className="divide-y divide-mist pl-5">
          {working.map((asked) => (
            <AskedLine key={asked.query} asked={asked} />
          ))}
        </ul>
        {quiet.length > 0 && (
          <details className="mt-1 pl-5">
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
      </Collapsible>
    </div>
  )
}

/** One query, and what it read and found, or that it is the sponsor's name, always asked. */
function AskedLine(props: { asked: Asked[number] }) {
  const { query, count, always } = props.asked
  return (
    <li className="flex items-baseline justify-between gap-4 py-1">
      <span className="min-w-0 truncate text-graphite" title={query}>
        {query}
      </span>
      <span className="tabular shrink-0 text-ash">
        {always && 'always asked · '}
        {count.read} read · <span className={count.kept > 0 ? 'font-medium text-field-green-deep' : undefined}>{count.kept} found</span>
      </span>
    </li>
  )
}
