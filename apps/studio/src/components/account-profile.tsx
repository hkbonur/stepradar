import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { REPLIES_PER_DAY_MAX, REPLIES_PER_DAY_MIN, placeLabel, placeOf, profileEditLink } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { Button, Card, ErrorLine, Field, type FormState, Input, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { plural } from '@/lib/format'

/** The niche field's hint, on the setup and on the profile: the classifier judges every thread against the niche, so it names readers' topics, not the sponsor. */
export const NICHE_HINT = 'What the account talks about, in its readers\' words ("n8n workflows for agencies"), not the sponsor\'s name.'

/** The reply budget field's hint: zero turns the listener off for the account. */
export function repliesPerDayHint(repliesPerDay: number): string {
  return repliesPerDay === 0 ? 'Off: listens to nobody' : 'Drafts for you to post'
}

/**
 * The account as it was set up, as one card: who it talks to, how many
 * replies it drafts a day, the sponsor dial and its bio.
 */
export function ProfileCard(props: { account: Doc<'accounts'> }) {
  const account = props.account
  return (
    <Card title="Profile">
      <dl className="space-y-3 text-sm">
        {account.audience && <Row label="Audience">{account.audience}</Row>}
        <Row label={`On ${placeLabel(placeOf(account))}`}>
          {account.repliesPerDay === 0 ? (
            'Replies off.'
          ) : (
            <>
              <span className="tabular">{account.repliesPerDay}</span> {plural(account.repliesPerDay, 'reply', 'replies')} a day,{' '}
              {account.timezone}.
            </>
          )}
        </Row>
        <Row label="Sponsor dial">
          <span className="tabular">{Math.round(account.sponsorDial * 100)}%</span> of the week's replies may name your product unasked
        </Row>
        <Row label="Bio">
          {account.bio}
          <BioHint account={account} />
        </Row>
      </dl>
    </Card>
  )
}

/** Where the bio goes: the account's profile, which a reader of a reply opens next; once there, nothing to tick off. */
function BioHint(props: { account: Doc<'accounts'> }) {
  const link = profileEditLink(placeOf(props.account), props.account.handle)
  return (
    <span className="mt-1 block text-xs text-ash">
      Put it on the account's profile: people who read a reply open it next.
      {link !== null && (
        <>
          {' '}
          <a href={link} target="_blank" rel="noreferrer" className="underline decoration-fog hover:text-ink hover:decoration-ink">
            Open the profile
          </a>
        </>
      )}
    </span>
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
        name: text('name'),
        niche: text('niche'),
        // Cleared, the account has no audience: the writer then reads the niche alone.
        audience: text('audience') || undefined,
        tone: text('tone'),
        bio: text('bio'),
        bible: text('bible'),
        affiliationLine: text('affiliationLine'),
        sponsorDial: Number(form.get('sponsorDial')),
        repliesPerDay: Number(form.get('repliesPerDay')),
        timezone: text('timezone'),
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
        <Field label="Name">
          <Input name="name" defaultValue={p.name} required />
        </Field>
        <Field label="Niche" className="lg:col-span-2" hint={NICHE_HINT}>
          <Input name="niche" defaultValue={p.niche} required />
        </Field>
        <Field label="Audience" className="sm:col-span-2 lg:col-span-3" hint="Who it talks to. The writer reads it with the niche.">
          <Input name="audience" defaultValue={p.audience ?? ''} />
        </Field>
        <Field label="Tone" className="sm:col-span-2 lg:col-span-3">
          <Input name="tone" defaultValue={p.tone} required />
        </Field>
        <Field label="Bio" className="sm:col-span-2 lg:col-span-3">
          <Input name="bio" defaultValue={p.bio} required />
        </Field>
        <Field label="Account bible" className="sm:col-span-2 lg:col-span-3">
          <Textarea name="bible" defaultValue={p.bible} required className="min-h-28" />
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
        <Field label="Sponsor dial" hint="0 to 1: the share of the week's replies that may name your product unasked.">
          <Input name="sponsorDial" type="number" min={0} max={1} step={0.05} defaultValue={p.sponsorDial} />
        </Field>
        <Field label="Timezone" hint="The day's reply budget starts at its midnight.">
          <Input name="timezone" defaultValue={p.timezone} required />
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
