import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { REPLIES_PER_DAY_MAX, REPLIES_PER_DAY_MIN, placeLabel, placeOf } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { Button, Card, ErrorLine, Field, type FormState, Input, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { plural } from '@/lib/format'

/** The niche field's hint, on the setup and on the profile: the classifier judges every thread against the niche, so it names readers' topics, not the sponsor. */
export const NICHE_HINT =
  'What the account talks about and who it talks to, in its readers\' words ("n8n workflows for agencies, for the people who run them"), not the sponsor\'s name.'

/** The tone field's hint, on the setup and on the profile. */
export const TONE_HINT = 'Who the account is and how it speaks. What it must never say goes in a rule.'

/** The reply budget field's hint: zero turns the listener off for the account. */
export function repliesPerDayHint(repliesPerDay: number): string {
  return repliesPerDay === 0 ? 'Off: listens to nobody' : 'Drafts for you to post, counted from midnight on your computer'
}

/** The account as it was set up, as one card: how it sounds, how it says it builds the product, and how many replies it drafts a day. */
export function ProfileCard(props: { account: Doc<'accounts'> }) {
  const account = props.account
  return (
    <Card title="Profile">
      <dl className="space-y-3 text-sm">
        <Row label="Tone">{account.tone}</Row>
        <Row label="Affiliation line">{account.affiliationLine}</Row>
        <Row label={`On ${placeLabel(placeOf(account))}`}>
          {account.repliesPerDay === 0 ? (
            'Replies off.'
          ) : (
            <>
              <span className="tabular">{account.repliesPerDay}</span> {plural(account.repliesPerDay, 'reply', 'replies')} a day.
            </>
          )}
        </Row>
      </dl>
    </Card>
  )
}

/** One fact of the profile: its label in 12px ash over it, so a long value never squeezes into a narrow column. */
function Row(props: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ash">{props.label}</dt>
      <dd className="mt-0.5">{props.children}</dd>
    </div>
  )
}

export function AccountSettings(props: { account: Doc<'accounts'>; onDone: () => void }) {
  const update = useMutation(api.private.accounts.update)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const [repliesPerDay, setRepliesPerDay] = React.useState(props.account.repliesPerDay)
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    setState({ status: 'saving' })
    try {
      await update({
        accountId: props.account._id,
        niche: text('niche'),
        tone: text('tone'),
        affiliationLine: text('affiliationLine'),
        repliesPerDay: Number(form.get('repliesPerDay')),
      })
      props.onDone()
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const p = props.account
  return (
    <Card title="Settings" description="What the listener and the writer read for this account." className="mb-6">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Niche" className="sm:col-span-2 lg:col-span-3" hint={NICHE_HINT}>
          <Input name="niche" defaultValue={p.niche} required />
        </Field>
        <Field label="Tone" className="sm:col-span-2 lg:col-span-3" hint={TONE_HINT}>
          <Textarea name="tone" defaultValue={p.tone} required className="min-h-28" />
        </Field>
        <Field
          label="Affiliation line"
          hint="Said as written in every draft that names your product."
          className="sm:col-span-2 lg:col-span-3"
        >
          <Input name="affiliationLine" defaultValue={p.affiliationLine} required />
        </Field>
        <Field label="Replies a day" hint={repliesPerDayHint(repliesPerDay)}>
          <Input
            name="repliesPerDay"
            type="number"
            required
            min={REPLIES_PER_DAY_MIN}
            max={REPLIES_PER_DAY_MAX}
            step={1}
            defaultValue={p.repliesPerDay}
            onChange={(event) => {
              const next = event.target.valueAsNumber
              if (!Number.isNaN(next)) setRepliesPerDay(next)
            }}
          />
        </Field>
        {state.status === 'error' && (
          <div className="sm:col-span-2 lg:col-span-3">
            <ErrorLine>{state.message}</ErrorLine>
          </div>
        )}
        <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
          <Button type="submit" variant="primary" busy={state.status === 'saving'}>
            Save
          </Button>
          <Button variant="ghost" onClick={props.onDone}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  )
}
