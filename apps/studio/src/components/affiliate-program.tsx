import { api } from '@stepradar/convex/_generated/api'
import {
  AFFILIATE_PROGRAM_LIMITS,
  affiliateProgramProblems,
  affiliateProgramText,
  type AffiliateProgram,
  type AffiliateProgramText,
} from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { errorMessage } from '@/lib/errors'
import { CharacterCounter } from './character-counter'
import { Button, Card, ErrorLine, Field, Input, SavedNote, Textarea, type SaveState } from './ui'

/**
 * The sponsor's affiliate program (ADR 0014, decision 5), as the program
 * itself states it: a first message to a backlink's site names it in one
 * line with its signup page, and an answer to a site that asked for money
 * gives its terms as stored (ADR 0016),
 * never shortened to its best rate. Empty until the operator gives its
 * signup page and commission; Remove takes it back, and a message then
 * offers nothing. Its fields are saved together; what Stepradar kept
 * (trimmed, the signup page with its scheme, the domain bare) refills them.
 */
export function AffiliateProgramCard(props: { saved: AffiliateProgram | undefined; sponsorUrl: string }) {
  const setProgram = useMutation(api.private.backlinks.setAffiliateProgram)
  const removeProgram = useMutation(api.private.backlinks.removeAffiliateProgram)
  const saved = affiliateProgramText(props.saved)
  const savedKey = Object.values(saved).join('\u0000')
  const [draft, setDraft] = React.useState(saved)
  // What the form last took from the backend; null after a save, so it takes what Stepradar kept, even unchanged.
  const [shown, setShown] = React.useState<string | null>(savedKey)
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  // What is saved changed (this save or another tab's): the form shows it, and "Saved" stays.
  if (shown !== savedKey) {
    setShown(savedKey)
    setDraft(saved)
  }
  const commissionId = React.useId()
  // Problems show once the operator starts typing, so a blank program does not open in red.
  const touched = Object.values(draft).some((value) => value.trim() !== '')
  const problems = touched ? affiliateProgramProblems(draft, props.sponsorUrl) : []
  const invalid = (field: keyof AffiliateProgramText) => problems.some((problem) => problem.field === field) || undefined
  const patch = (change: Partial<AffiliateProgramText>) => {
    setDraft((current) => ({ ...current, ...change }))
    if (state.status !== 'saving') setState({ status: 'idle' })
  }
  /** Runs one change of what is stored, which says in words what it did. */
  const run = async (change: () => Promise<string>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      const message = await change()
      setShown(null)
      setState({ status: 'saved', message })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card
      title="Affiliate program"
      description="A first message to a backlink’s site names it in one line with its signup page. A site that asks for money gets its terms exactly as stated here. With none here, a message offers nothing."
    >
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          if (!touched || problems.length > 0) return
          void run(async () => {
            await setProgram(draft)
            return 'Saved'
          })
        }}
      >
        <Field label="Where a site signs up">
          <Input
            name="url"
            value={draft.url}
            onChange={(event) => patch({ url: event.target.value })}
            aria-invalid={invalid('url')}
            placeholder="ledgerly.example/affiliates"
            autoComplete="url"
          />
        </Field>
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={commissionId} className="text-xs font-medium text-graphite">
              What it pays
            </label>
            <CharacterCounter
              id={`${commissionId}-counter`}
              length={draft.commission.trim().length}
              limit={AFFILIATE_PROGRAM_LIMITS.commission}
            />
          </div>
          <Textarea
            id={commissionId}
            name="commission"
            value={draft.commission}
            onChange={(event) => patch({ commission: event.target.value })}
            aria-invalid={invalid('commission')}
            placeholder="25% of each payment for 12 months, on monthly plans only; 60-day cookie; paid monthly from $50."
            className="min-h-20"
            aria-describedby={`${commissionId}-counter ${commissionId}-hint`}
          />
          <span id={`${commissionId}-hint`} className="text-xs text-ash">
            As the program states it, with its tiers, plans and window: a site that asks gets it as written, never its best rate alone.
          </span>
        </div>
        <Field label="What someone who signs up through the link gets (optional)" hint="A discount, if the program gives one.">
          <Input
            name="offer"
            value={draft.offer}
            onChange={(event) => patch({ offer: event.target.value })}
            aria-invalid={invalid('offer')}
            placeholder="50% off the monthly plan for 3 months"
          />
        </Field>
        <Field
          label="The domain its links go through (optional)"
          hint="Only when the program’s links go through an affiliate network’s domain, not your product’s own. A later read counts a link there as yours."
        >
          <Input
            name="linkDomain"
            value={draft.linkDomain}
            onChange={(event) => patch({ linkDomain: event.target.value })}
            aria-invalid={invalid('linkDomain')}
            placeholder="partners.network.example"
          />
        </Field>
        <ul aria-live="polite" className="space-y-1 text-xs text-signal-red-deep">
          {problems.map((problem) => (
            <li key={problem.message}>{problem.message}</li>
          ))}
        </ul>
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" busy={state.status === 'saving'} disabled={!touched || problems.length > 0}>
            Save
          </Button>
          {props.saved !== undefined && (
            <Button
              variant="ghost"
              onClick={() =>
                void run(async () => {
                  await removeProgram({})
                  return 'Removed: a message offers nothing.'
                })
              }
            >
              Remove the program
            </Button>
          )}
          <span aria-live="polite">{state.status === 'saved' && <SavedNote>{state.message}</SavedNote>}</span>
        </div>
      </form>
    </Card>
  )
}
