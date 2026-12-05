import { api } from '@stepradar/convex/_generated/api'
import { BACKLINK_SEARCH_LIMITS, backlinkSearchesProblem, plural, tidySearches } from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import { Button, Card } from './ui'
import { EditingNotes, SearchesEditor, useSearchesEditing } from './searches-editor'

/** What a backlink search looks like, for the editor's placeholder: a shape that finds pages a product is named on. */
const EXAMPLE = 'best invoicing tools for freelancers'

/**
 * The workspace's backlink searches (ADR 0014, decision 2): what Stepradar
 * looks up in Google's results for backlinks, never under the operator's
 * Google account. Propose has Claude write them from the product, its
 * website and its profile, into the editor; nothing is saved until the
 * operator saves.
 */
export function BacklinkSearchesCard(props: { saved: string[] }) {
  const setSearches = useMutation(api.private.backlinks.setSearches)
  const proposeSearches = useAction(api.private.backlinks.proposeSearches)
  const edit = useSearchesEditing({ propose: () => proposeSearches({}), noun: { one: 'backlink search', many: 'backlink searches' } })
  const { editing, proposal, cannotPropose } = edit
  return (
    <Card
      title="Backlink searches"
      count={props.saved.length}
      description="What Stepradar looks up in Google’s results, signed out, for pages whose readers may need your product: lists of tools, guides that name tools, perk sites and directories."
      actions={
        editing === null && (
          <div className="flex flex-wrap items-center gap-2">
            {cannotPropose === null && (
              <Button size="sm" variant="outline" busy={proposal.status === 'proposing'} onClick={() => void edit.propose()}>
                Propose backlink searches
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => edit.open(props.saved.join('\n'))}>
              Edit backlink searches
            </Button>
          </div>
        )
      }
    >
      <div className="text-xs">
        <EditingNotes editing={edit} />
        {editing === null ? (
          <SavedList saved={props.saved} />
        ) : (
          <SearchesEditor
            editing={edit}
            text={editing.text}
            label="Backlink searches, one a line"
            placeholder={EXAMPLE}
            problem={backlinkSearchesProblem(editing.text.split('\n'))}
            hint={`One backlink search a line, ${tidySearches(editing.text.split('\n')).length} of ${BACKLINK_SEARCH_LIMITS.count}, in plain Google words: a phrase in quotes, -site: to leave a site out.`}
            saveLabel="Save backlink searches"
            proposeLabel="Propose backlink searches"
            onSave={() =>
              void edit.store(async () => {
                const kept = await setSearches({ searches: editing.text.split('\n') })
                return `Saved ${kept} ${plural(kept, 'backlink search', 'backlink searches')}.`
              })
            }
          />
        )}
      </div>
    </Card>
  )
}

/** The backlink searches saved now, one a line in mono, or what to do while there are none. */
function SavedList(props: { saved: string[] }) {
  if (props.saved.length === 0)
    return <p className="text-ash">None yet. Propose backlink searches has Claude write them from your product, or write your own.</p>
  return (
    <ul className="divide-y divide-mist">
      {props.saved.map((search) => (
        <li key={search} className="truncate py-1 font-mono text-graphite" title={search}>
          {search}
        </li>
      ))}
    </ul>
  )
}
