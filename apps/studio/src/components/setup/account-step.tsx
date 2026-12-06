import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import {
  PLATFORMS,
  PLATFORM_HANDLES,
  REPLIES_PER_DAY_DEFAULT,
  REPLIES_PER_DAY_MAX,
  REPLIES_PER_DAY_MIN,
  bareHandle,
  handleOf,
  identityProblems,
  placeLabel,
  placeOf,
  proposalProblems,
  type AccountIdentity,
  type Forum,
  type Platform,
  type PlatformPlace,
} from '@stepradar/shared'
import { useAction, useMutation, useQuery } from 'convex/react'
import React from 'react'
import { AccountMark } from '@/components/account-mark'
import { AccountProfileFields, NICHE_HINT, TONE_HINT, repliesPerDayHint } from '@/components/account-profile'
import { Button, ErrorLine, Field, Input, Skeleton, Textarea } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { StepCard } from './setup-frame'

const PLATFORM_CHOICES: Record<Platform, string> = { reddit: 'Reddit', x: 'X', linkedin: 'LinkedIn', forum: 'A product forum' }

/** What the handle field asks for on each platform. */
const HANDLE_LABELS: Record<Platform, string> = {
  reddit: 'Reddit username',
  x: 'X handle',
  linkedin: 'LinkedIn profile',
  forum: 'Your username there',
}

const LEAD = 'The account you reply from. Add more later from the sidebar.'

/**
 * Step 4, the account (CONTEXT.md, Account): its platform, a forum's
 * address, its handle and replies a day, then the niche, tone and
 * affiliation line the session proposes from the product, for the operator
 * to edit. Continue creates it. Opened again once the account exists, the
 * step shows its profile, each field saved on its own.
 */
export function AccountStep(props: {
  accountId: Id<'accounts'> | null
  sponsorName: string
  cannotPropose: boolean
  /** The operator said they only use forums: the platform starts on a forum. */
  forumsOnly: boolean
  onBack?: () => void
  /** The account was created, on `platform`: the step after it depends on where it takes part. */
  onCreated: (accountId: Id<'accounts'>, platform: Platform) => void
  onDone: () => void
}) {
  if (props.accountId !== null) return <AccountMade accountId={props.accountId} onBack={props.onBack} onDone={props.onDone} />
  return <NewAccount {...props} />
}

/** The account the step made, opened again: its profile, each field saved on its own. */
function AccountMade(props: { accountId: Id<'accounts'>; onBack?: () => void; onDone: () => void }) {
  const data = useQuery(api.private.accounts.get, { accountId: props.accountId })
  return (
    <StepCard
      title="Your account"
      lead={
        data === undefined || data === null
          ? LEAD
          : `${handleOf(data.account)} on ${placeLabel(placeOf(data.account))}. Change its profile here, or later on its page.`
      }
      onBack={props.onBack}
      actions={
        <Button variant="primary" onClick={props.onDone}>
          Continue
        </Button>
      }
    >
      {data === undefined && <Skeleton className="h-64" />}
      {data !== undefined && data !== null && <AccountProfileFields account={data.account} />}
    </StepCard>
  )
}

/** An account as the operator names it, then the proposal they edit. */
interface Draft {
  platform: Platform
  /** On a forum, its address as the operator typed it. */
  forumAddress: string
  handle: string
  niche: string
  tone: string
  affiliationLine: string
  repliesPerDay: number
}

/** The forum found at an address; a changed address is found again. */
type FoundForum = { address: string; forum: Forum }

type Busy = 'idle' | 'proposing' | 'creating'

function NewAccount(props: {
  sponsorName: string
  cannotPropose: boolean
  forumsOnly: boolean
  onBack?: () => void
  onCreated: (accountId: Id<'accounts'>, platform: Platform) => void
}) {
  const propose = useAction(api.private.accountSetup.propose)
  const checkForum = useAction(api.private.accountSetup.checkForum)
  const create = useMutation(api.private.accountSetup.create)
  const formId = React.useId()
  const [draft, setDraft] = React.useState<Draft>(() => ({
    platform: props.forumsOnly ? 'forum' : 'reddit',
    forumAddress: '',
    handle: '',
    niche: '',
    tone: '',
    affiliationLine: '',
    repliesPerDay: REPLIES_PER_DAY_DEFAULT,
  }))
  const [found, setFound] = React.useState<FoundForum | null>(null)
  const [busy, setBusy] = React.useState<Busy>('idle')
  const [error, setError] = React.useState<string | null>(null)
  const [proposed, setProposed] = React.useState(false)
  // Problems show once the operator tried to go on, so a blank form never opens red.
  const [tried, setTried] = React.useState(false)
  const patch = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }))
    setError(null)
  }
  const handle = bareHandle(draft.handle, draft.platform)
  const forum = found !== null && found.address === draft.forumAddress.trim() ? found.forum : null
  // A forum's handle is checked once the forum is found; the backend checks it again either way.
  const identity: AccountIdentity | null =
    draft.platform !== 'forum' ? { platform: draft.platform, handle } : forum === null ? null : { platform: 'forum', forum, handle }
  const allProblems = [
    ...(draft.platform === 'forum' && draft.forumAddress.trim() === '' ? ['Give the forum’s address.'] : []),
    ...(identity === null ? [] : identityProblems(identity)),
    ...proposalProblems(draft, props.sponsorName),
  ]
  const problems = tried ? allProblems : []

  /** The account's place: Reddit, X, LinkedIn, or the forum at the address, found again if the address changed. */
  const placeNow = async (): Promise<PlatformPlace> => {
    if (draft.platform !== 'forum') return { platform: draft.platform }
    if (forum !== null) return { platform: 'forum', forum }
    const address = draft.forumAddress.trim()
    const at = await checkForum({ address })
    setFound({ address, forum: at })
    return { platform: 'forum', forum: at }
  }

  const askForProposal = async () => {
    setBusy('proposing')
    setError(null)
    try {
      const identity: AccountIdentity = { ...(await placeNow()), handle }
      const proposal = await propose(identity)
      patch(proposal)
      setProposed(true)
      setBusy('idle')
    } catch (caught) {
      setError(errorMessage(caught))
      setBusy('idle')
    }
  }

  const createAccount = async () => {
    setTried(true)
    if (busy !== 'idle' || allProblems.length > 0) return
    setBusy('creating')
    setError(null)
    try {
      const place = await placeNow()
      const accountId = await create({
        ...place,
        handle,
        niche: draft.niche,
        tone: draft.tone,
        affiliationLine: draft.affiliationLine,
        repliesPerDay: draft.repliesPerDay,
      })
      props.onCreated(accountId, place.platform)
    } catch (caught) {
      setError(errorMessage(caught))
      setBusy('idle')
    }
  }

  return (
    <StepCard
      title="Your account"
      lead={LEAD}
      onBack={props.onBack}
      actions={
        <Button type="submit" form={formId} variant="primary" busy={busy === 'creating'}>
          Continue
        </Button>
      }
    >
      <form
        id={formId}
        noValidate
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault()
          void createAccount()
        }}
      >
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-graphite">Platform</legend>
          <div className="flex flex-wrap gap-2">
            {PLATFORMS.map((candidate) => (
              <label
                key={candidate}
                className="flex h-10 cursor-pointer items-center gap-2 rounded-[10px] border border-mist pr-3.5 pl-1.5 text-sm transition-colors duration-150 ease-out-quint has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus"
              >
                <input
                  type="radio"
                  name="platform"
                  value={candidate}
                  checked={candidate === draft.platform}
                  onChange={() => patch({ platform: candidate })}
                  className="sr-only"
                />
                <AccountMark platform={candidate} size={26} state="idle" />
                {PLATFORM_CHOICES[candidate]}
              </label>
            ))}
          </div>
        </fieldset>
        {draft.platform === 'forum' && (
          <Field label="Forum address" hint="Any page of the forum will do, such as community.n8n.io.">
            <Input
              value={draft.forumAddress}
              onChange={(event) => patch({ forumAddress: event.target.value })}
              placeholder="community.n8n.io"
              autoComplete="url"
            />
          </Field>
        )}
        {forum !== null && <ForumRead forum={forum} />}
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <Field label={HANDLE_LABELS[draft.platform]} hint={PLATFORM_HANDLES[draft.platform].hint}>
            <Input value={draft.handle} onChange={(event) => patch({ handle: event.target.value })} autoComplete="username" />
          </Field>
          <Field label="Replies a day" hint={repliesPerDayHint(draft.repliesPerDay)}>
            <Input
              type="number"
              inputMode="numeric"
              min={REPLIES_PER_DAY_MIN}
              max={REPLIES_PER_DAY_MAX}
              step={1}
              defaultValue={draft.repliesPerDay}
              onChange={(event) => {
                // Uncontrolled: a controlled number field snaps back the moment it is cleared to type a new value.
                const next = event.target.valueAsNumber
                if (!Number.isNaN(next)) patch({ repliesPerDay: next })
              }}
            />
          </Field>
        </div>
        {draft.platform === 'reddit' && (
          <p className="text-[13px] text-ash">
            Post to Reddit posts as whoever is signed in to Reddit in your Chrome: sign in there as this account.
          </p>
        )}
        <div className="space-y-4 border-t border-mist pt-5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {props.cannotPropose && (
              <p className="text-sm text-graphite">
                Claude Code proposes these from {props.sponsorName} once it is connected. Fill them in yourself meanwhile.
              </p>
            )}
            {!props.cannotPropose && (
              <>
                <Button busy={busy === 'proposing'} disabled={handle === ''} onClick={() => void askForProposal()}>
                  {proposed ? 'Propose again' : `Propose from ${props.sponsorName}`}
                </Button>
                <span aria-live="polite" className="text-xs text-ash">
                  {busy === 'proposing' && 'Proposing…'}
                  {busy !== 'proposing' && proposed && 'Proposed from your product. Change anything.'}
                  {busy !== 'proposing' && !proposed && 'Name the account first; the rest is proposed from your product.'}
                </span>
              </>
            )}
          </div>
          <Field label="Who it talks to" hint={NICHE_HINT}>
            <Input value={draft.niche} onChange={(event) => patch({ niche: event.target.value })} />
          </Field>
          <Field label="Tone" hint={TONE_HINT}>
            <Textarea value={draft.tone} onChange={(event) => patch({ tone: event.target.value })} className="min-h-20" />
          </Field>
          <Field
            label="How it says you build it"
            hint={`Said word for word in every draft that names ${props.sponsorName}. Example: "I build ${props.sponsorName}, so weigh that."`}
          >
            <Input value={draft.affiliationLine} onChange={(event) => patch({ affiliationLine: event.target.value })} />
          </Field>
        </div>
        <div aria-live="polite" className="space-y-1">
          {problems.map((problem) => (
            <p key={problem} className="text-xs text-signal-red-deep">
              {problem}
            </p>
          ))}
          {error !== null && <ErrorLine>{error}</ErrorLine>}
        </div>
      </form>
    </StepCard>
  )
}

/** What Stepradar reads of the forum found at the address: a Discourse or an inSided forum is read, any other is not. */
function ForumRead(props: { forum: Forum }) {
  if (props.forum.software === 'discourse') {
    return (
      <p className="text-sm text-graphite">
        {props.forum.name} runs on Discourse, so Stepradar reads its new topics and what you post there.
      </p>
    )
  }
  if (props.forum.software === 'insided') {
    return (
      <p className="text-sm text-graphite">
        {props.forum.name} runs on inSided, so Stepradar reads its new topics. It cannot see what you post there: give the link when you
        mark a reply posted.
      </p>
    )
  }
  return (
    <p className="text-sm text-signal-red-deep">
      Stepradar cannot read {props.forum.name}: it reads forums that run on Discourse or inSided.
    </p>
  )
}
