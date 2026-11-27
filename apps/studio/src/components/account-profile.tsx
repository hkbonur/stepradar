import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { REPLIES_PER_DAY_MAX, REPLIES_PER_DAY_MIN } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { Button, Card, ErrorLine, Input, SavedNote, type SaveState, Textarea } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'

/** The niche field's hint, on the setup and on the profile: the classifier judges every thread against the niche, so it names readers' topics, not the sponsor. */
export const NICHE_HINT = 'In their words, not your product’s name. Example: "n8n workflows for agencies, and the people who run them".'

/** The tone field's hint, on the setup and on the profile. */
export const TONE_HINT = 'Example: "A freelance builder. Short, plain, no hype." What it must never say goes in a rule.'

/** The reply budget field's hint: zero turns the listener off for the account. */
export function repliesPerDayHint(repliesPerDay: number): string {
  return repliesPerDay === 0 ? 'Off: it looks for nobody' : 'The most drafts it writes for you each day.'
}

/**
 * The account's profile (CONTEXT.md, Account): its niche, tone, affiliation
 * line and replies a day, each saved on its own, so an edit to one never
 * carries a stale copy of another.
 */
export function ProfileCard(props: { account: Doc<'accounts'> }) {
  return (
    <Card title="Profile" description="What Stepradar looks for and how Claude writes, for this account.">
      <AccountProfileFields account={props.account} />
    </Card>
  )
}

/** The profile's fields, each saved on its own: the account page's Profile, and the setup's account step once the account exists. */
export function AccountProfileFields(props: { account: Doc<'accounts'> }) {
  const update = useMutation(api.private.accounts.update)
  const accountId = props.account._id
  return (
    <div className="space-y-5">
      <ProfileField
        label="Who it talks to"
        kind="line"
        saved={props.account.niche}
        hint={() => NICHE_HINT}
        save={(text) => update({ accountId, niche: text })}
      />
      <ProfileField
        label="Tone"
        kind="text"
        saved={props.account.tone}
        hint={() => TONE_HINT}
        save={(text) => update({ accountId, tone: text })}
      />
      <ProfileField
        label="How it says you build it"
        kind="line"
        saved={props.account.affiliationLine}
        hint={() => 'Said word for word in every draft that names your product. Example: "I build this, so weigh that."'}
        save={(text) => update({ accountId, affiliationLine: text })}
      />
      <ProfileField
        label="Replies a day"
        kind="number"
        saved={String(props.account.repliesPerDay)}
        hint={(text) => repliesPerDayHint(Number(text))}
        save={(text) => {
          if (text.trim() === '') throw new Error(`Say how many replies it drafts a day, ${REPLIES_PER_DAY_MIN} to ${REPLIES_PER_DAY_MAX}.`)
          return update({ accountId, repliesPerDay: Number(text) })
        }}
      />
    </div>
  )
}

/**
 * One field of the profile, saved on its own: Save shows at the right of its
 * label once the text differs from what is saved, and "Saved" with a check
 * after the save, until the next edit. A refusal shows under the field, in
 * the backend's words. What Stepradar kept (trimmed) refills the field.
 */
function ProfileField(props: {
  label: string
  kind: 'line' | 'text' | 'number'
  saved: string
  hint: (text: string) => string
  save: (text: string) => Promise<unknown>
}) {
  const id = React.useId()
  const [text, setText] = React.useState(props.saved)
  // What the field last took from the backend; null after a save, so the field takes what Stepradar kept, even unchanged.
  const [shown, setShown] = React.useState<string | null>(props.saved)
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  // What is saved changed (this save, or another tab's): the field shows it, and this field's "Saved" stays.
  if (shown !== props.saved) {
    setShown(props.saved)
    setText(props.saved)
  }
  const changed = text !== props.saved
  const edit = (next: string) => {
    setText(next)
    if (state.status !== 'saving') setState({ status: 'idle' })
  }
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state.status === 'saving' || !changed) return
    setState({ status: 'saving' })
    try {
      await props.save(text)
      setShown(null)
      setState({ status: 'saved', message: 'Saved' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const control = {
    id,
    name: props.label,
    value: text,
    'aria-describedby': cn(`${id}-hint`, { [`${id}-error`]: state.status === 'error' }),
    'aria-invalid': state.status === 'error' || undefined,
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-1.5" noValidate>
      <div className="flex min-h-7 items-center justify-between gap-3">
        <label htmlFor={id} className="text-xs font-medium text-graphite">
          {props.label}
        </label>
        <span aria-live="polite" className="flex items-center">
          {changed && (
            <Button type="submit" size="sm" variant="primary" busy={state.status === 'saving'}>
              Save<span className="sr-only"> the {props.label.toLowerCase()}</span>
            </Button>
          )}
          {state.status === 'saved' && <SavedNote>{state.message}</SavedNote>}
        </span>
      </div>
      {props.kind === 'text' && <Textarea {...control} className="min-h-24" onChange={(event) => edit(event.target.value)} />}
      {props.kind === 'line' && <Input {...control} onChange={(event) => edit(event.target.value)} />}
      {props.kind === 'number' && (
        <Input
          {...control}
          type="number"
          inputMode="numeric"
          min={REPLIES_PER_DAY_MIN}
          max={REPLIES_PER_DAY_MAX}
          step={1}
          className="w-24"
          onChange={(event) => edit(event.target.value)}
        />
      )}
      <span id={`${id}-hint`} className="text-xs text-ash">
        {props.hint(text)}
      </span>
      {state.status === 'error' && (
        <div id={`${id}-error`}>
          <ErrorLine>{state.message}</ErrorLine>
        </div>
      )}
    </form>
  )
}
