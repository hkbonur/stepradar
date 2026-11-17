import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import {
  VOICE_SAMPLE_MIN,
  VOICE_TRAITS_MAX,
  voiceEditProblems,
  type Habit,
  type Voice,
  type VoiceEdit,
  handleOf,
  placeLabel,
  placeOf,
} from '@stepradar/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { HistorySection } from '@/components/account-history'
import { ConnectButton } from '@/components/connect-button'
import { LengthMixBar } from '@/components/length-mix-bar'
import { JobState } from '@/components/status'
import { AccountFrame } from '@/components/account-frame'
import { Button, Card, ErrorLine, Field, type FormState, Input, Mono, Pill, Skeleton, Textarea } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { languageName, plural, relativeTime } from '@/lib/format'

// `$accountId_`: the same /accounts/:id/voice address, outside the account page's route. The account page renders no
// outlet, so a route nested under it would show the account page and never this one.
export const Route = createFileRoute('/accounts/$accountId_/voice')({ component: VoicePage })

type AccountData = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>
type Job = Doc<'jobs'>

/** Emoji and hashtag habits as plain words. */
const HABIT_WORDS: Record<Habit, string> = { never: 'Never', rare: 'Rarely', often: 'Often' }

/**
 * An account's voice: its imported history and the voice learned from it
 * (DESIGN.md, Voice page).
 */
function VoicePage() {
  const params = Route.useParams()
  const accountId = params.accountId as Id<'accounts'>
  const data = useQuery(api.private.accounts.get, { accountId })
  return (
    <AccountFrame
      accountId={accountId}
      tab="voice"
      lead={
        data != null && (
          <span className="text-ash">How the account writes on {placeLabel(placeOf(data.account))}, learned from its own items.</span>
        )
      }
    >
      {data === undefined && <Skeleton className="h-96 rounded-xl" />}
      {data != null && <VoiceSections data={data} />}
    </AccountFrame>
  )
}

/** Split from the page so the history queries run once the account is known. */
function VoiceSections(props: { data: AccountData }) {
  const account = props.data.account
  // The history's totals are what the page reads (the query takes at least one post).
  const history = useQuery(api.private.history.history, { accountId: account._id, limit: 1 })
  // The newest 50 of the account's jobs: the page's two jobs are found among them, where the account's own 12 can miss them.
  const jobs = useQuery(api.private.jobs.recent, { accountId: account._id })
  const providers = useQuery(api.private.providers.status, {})
  if (history === undefined || jobs === undefined || providers === undefined) {
    return <Skeleton className="h-96 rounded-xl" />
  }
  const newestJob = (kind: Job['kind']): Job | null => {
    const job = jobs.find((candidate) => candidate.kind === kind)
    return job === undefined ? null : job
  }
  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-6">
        <VoiceSection account={account} originals={history.totals.originals} job={newestJob('learn_voice')} />
      </div>
      <div className="min-w-0 space-y-6">
        <AccountSection account={account} connection={props.data.connection} />
        <HistorySection
          accountId={account._id}
          totals={history.totals}
          clearing={history.clearing}
          importJob={newestJob('import_history')}
          place={placeOf(account)}
          readsActivity={props.data.reads.includes('activity')}
          mock={providers.mode === 'mock'}
        />
      </div>
    </div>
  )
}

/**
 * The account and its connection: on a platform that reads it only once the
 * operator lets it, whether it is connected and as whom, with Connect while
 * it is not; elsewhere, that it is read by its handle.
 */
function AccountSection(props: { account: Doc<'accounts'>; connection: AccountData['connection'] }) {
  return (
    <Card title="Connection">
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-xs text-ash">On {placeLabel(placeOf(props.account))}</dt>
        <dd>
          <Mono>{handleOf(props.account)}</Mono>
        </dd>
        <dt className="text-xs text-ash">Connection</dt>
        <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <ConnectionLine account={props.account} connection={props.connection} />
        </dd>
      </dl>
    </Card>
  )
}

/** Where the connection stands, in words; Connect while the reader cannot read the account yet. */
function ConnectionLine(props: { account: Doc<'accounts'>; connection: AccountData['connection'] }) {
  const connection = props.connection
  switch (connection.kind) {
    case 'needless':
      return <span>None needed: Stepradar reads it by the handle.</span>
    case 'connected':
      return (
        <span>
          Connected as <Mono>{handleOf({ platform: props.account.platform, handle: connection.username })}</Mono>{' '}
          {relativeTime(connection.connectedAt)}
          {connection.mock && ' (mock)'}.
        </span>
      )
    case 'missing':
    case 'pending':
    case 'revoked':
      return (
        <>
          <Pill tint="alert-amber">Waiting on you</Pill>
          {connection.kind === 'revoked' && <span>{connection.error}</span>}
          <ConnectButton accountId={props.account._id} />
        </>
      )
  }
}

/**
 * The voice: learn it from the history, then edit what the LLM wrote
 * (language, summary, traits). The length mix and the habits are counted from
 * the posts, so they are shown, not edited; learning again recounts them.
 */
function VoiceSection(props: { account: Doc<'accounts'>; originals: number; job: Job | null }) {
  const learnVoice = useMutation(api.private.history.learnVoice)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const voice = props.account.voice
  const jobBusy = props.job?.status === 'queued' || props.job?.status === 'running'
  const tooFew = props.originals < VOICE_SAMPLE_MIN
  const learn = async () => {
    setState({ status: 'saving' })
    try {
      await learnVoice({ accountId: props.account._id })
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <Card
      title="Voice"
      description={
        voice ? (
          <>
            Learned from <span className="tabular">{voice.sampleSize}</span> posts, {relativeTime(voice.learnedAt)}.
          </>
        ) : undefined
      }
      actions={
        <Button
          variant={voice ? 'outline' : 'primary'}
          size="sm"
          disabled={tooFew}
          busy={state.status === 'saving' || jobBusy}
          onClick={learn}
        >
          {voice ? 'Learn again' : 'Learn the voice'}
        </Button>
      }
    >
      {/* Visible text, not a tooltip: a disabled button does not reliably show one. */}
      {tooFew && (
        <p className="text-xs text-ash">
          The voice is learned from at least {VOICE_SAMPLE_MIN} of the account's own items, replies not counted;{' '}
          {plural(props.originals, 'there is', 'there are')} <span className="tabular">{props.originals}</span>.
        </p>
      )}
      {voice && !tooFew && <p className="text-xs text-ash">Learning again replaces the language, summary and traits.</p>}
      {/* Mounted before the first job exists, so the job appearing is announced, and every status after it, done included. */}
      <div aria-live="polite" className="mt-2">
        {props.job && <JobState job={props.job} />}
      </div>
      {state.status === 'error' && (
        <div className="mt-2">
          <ErrorLine>{state.message}</ErrorLine>
        </div>
      )}
      {voice ? <VoiceDetails accountId={props.account._id} voice={voice} /> : <NotLearned />}
    </Card>
  )
}

function VoiceDetails(props: { accountId: Id<'accounts'>; voice: Voice }) {
  const voice = props.voice
  return (
    <div className="mt-5 grid gap-8 border-t border-mist pt-5 lg:grid-cols-[1.4fr_1fr]">
      {/* Keyed on the voice it edits: a save or a new learn remounts it with the stored values. */}
      <VoiceForm
        key={[voice.learnedAt, voice.language, voice.summary, ...voice.traits].join('\u0000')}
        accountId={props.accountId}
        voice={voice}
      />
      <div className="space-y-5">
        <div>
          <h3 className="mb-2 text-xs font-medium text-graphite">Length mix</h3>
          <LengthMixBar mix={voice.lengthMix} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-xs text-ash">Emoji</dt>
          <dd>{HABIT_WORDS[voice.emoji]}</dd>
          <dt className="text-xs text-ash">Hashtags</dt>
          <dd>{HABIT_WORDS[voice.hashtags]}</dd>
        </dl>
        <p className="text-xs text-ash">Counted from the account's own items.</p>
      </div>
    </div>
  )
}

/** Without a voice the writer keeps its first behavior, and the page says what that is. */
function NotLearned() {
  return (
    <div className="mt-5 max-w-[40rem] border-t border-mist pt-5">
      <p className="text-sm">Not learned yet. Until it is, the writer drafts replies in English in the account bible's tone.</p>
    </div>
  )
}

/**
 * What the LLM wrote, edited in place. Traits are one per line; a blank line
 * is spacing, not an empty trait, so it is dropped. The form checks the edit
 * the way the backend does (shared voiceEditProblems) and lists every problem
 * while the operator types, so Save only sends an edit the backend takes. A
 * field with a problem is marked invalid and described by the list, which sits
 * in a polite live region that stays mounted, so a problem is heard as it
 * appears.
 */
function VoiceForm(props: { accountId: Id<'accounts'>; voice: Voice }) {
  const updateVoice = useMutation(api.private.history.updateVoice)
  const [language, setLanguage] = React.useState(props.voice.language)
  const [summary, setSummary] = React.useState(props.voice.summary)
  const [traitsText, setTraitsText] = React.useState(props.voice.traits.join('\n'))
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const problemsId = React.useId()
  const edit = {
    language: language.trim(),
    summary: summary.trim(),
    traits: traitsText
      .split('\n')
      .map((trait) => trait.trim())
      .filter((trait) => trait.length > 0),
  }
  const problems = voiceEditProblems(edit)
  const dirty =
    edit.language !== props.voice.language ||
    edit.summary !== props.voice.summary ||
    edit.traits.join('\n') !== props.voice.traits.join('\n')
  const invalid = (field: keyof VoiceEdit) => problems.some((problem) => problem.field === field)
  const problemProps = (field: keyof VoiceEdit) => ({
    'aria-invalid': invalid(field),
    'aria-describedby': invalid(field) ? problemsId : undefined,
  })
  const name = languageName(edit.language)
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setState({ status: 'saving' })
    try {
      await updateVoice({ accountId: props.accountId, ...edit })
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Language" hint={name === null ? 'A language tag such as en, nb or tr.' : name}>
        <Input
          value={language}
          onChange={(event) => setLanguage(event.target.value)}
          required
          {...problemProps('language')}
          className="w-40 font-mono"
        />
      </Field>
      <Field label="Summary">
        <Textarea value={summary} onChange={(event) => setSummary(event.target.value)} required {...problemProps('summary')} />
      </Field>
      <Field label="Traits" hint={`One per line, at most ${VOICE_TRAITS_MAX}.`}>
        <Textarea
          value={traitsText}
          onChange={(event) => setTraitsText(event.target.value)}
          required
          {...problemProps('traits')}
          className="min-h-32"
        />
      </Field>
      <div aria-live="polite">
        {problems.length > 0 && (
          <ul id={problemsId} className="space-y-0.5 text-xs text-signal-red-deep">
            {problems.map((problem) => (
              <li key={problem.message}>{problem.message}</li>
            ))}
          </ul>
        )}
      </div>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <Button
        type="submit"
        variant={dirty ? 'primary' : 'outline'}
        busy={state.status === 'saving'}
        disabled={!dirty || problems.length > 0}
      >
        Save
      </Button>
    </form>
  )
}
