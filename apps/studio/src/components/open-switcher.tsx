import { api } from '@stepradar/convex/_generated/api'
import { SWITCHER_MESSAGE_LIMIT, accountInWords } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import React from 'react'
import { CopyButton } from './copy-button'
import { MetaLine, OpenTitle, Said, type ItemActions, type Open } from './open-item-parts'
import { Button, ClampedText, ErrorLine, ExternalLinkButton, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/** The open item's switcher (components/open-item.tsx): who is stuck with a competitor, their post, and the message drafted for them. */

type OpenSwitcherData = Extract<Open, { kind: 'switcher' }>

type SwitcherState = { status: 'idle' } | { status: 'saving'; action: 'contacted' | 'draft' } | { status: 'error'; message: string }

/**
 * Someone stuck with a competitor (ADR 0007): what they are stuck on, their
 * post, and their page, where the operator writes to them by hand. The writer
 * drafts a message only when asked; Contacted and Let go take them off the
 * list. One found in a competitor community (ADR 0011) has no account of the
 * operator's beside them, so the operator picks whose tone the message is in.
 */
export function OpenSwitcher(props: { open: OpenSwitcherData; titleId: string; actions: ItemActions }) {
  const { switcher, account, who, profileUrl, place, site, voices } = props.open
  const [voiceId, setVoiceId] = React.useState(voices[0]?._id)
  const contacted = useMutation(api.private.switchers.contacted)
  const letGo = useMutation(api.private.switchers.letGo)
  const draftMessage = useAction(api.private.switchers.draftMessage)
  const [state, setState] = React.useState<SwitcherState>({ status: 'idle' })
  const run = (action: 'contacted' | 'draft', send: () => Promise<unknown>, message: string, leaves: boolean) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action })
    send().then(
      () => {
        setState({ status: 'idle' })
        props.actions.done(message, leaves)
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  const busy = (action: 'contacted' | 'draft') => state.status === 'saving' && state.action === action
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine parts={[place, relativeTime(switcher.postedAt)]} href={switcher.url} site={site} />
        <OpenTitle id={props.titleId}>
          {switcher.author.name}{' '}
          {/* A competitor community shows one name; a platform's handle is shown beside the name only where it differs. */}
          {who !== switcher.author.name && <span className="font-mono text-[0.8125rem] font-normal text-ash">{who} </span>}
          is stuck with {switcher.stuckWith.competitor}
        </OpenTitle>
        <Said who="Stuck on:">{switcher.stuckWith.problem}</Said>
        {switcher.quote !== undefined && <Said who="In their words:">“{switcher.quote}”</Said>}
      </div>
      <div className="rounded-xl bg-paper-warm px-4 py-3">
        {switcher.title !== null && <h3 className="mb-1 text-sm font-medium">{switcher.title}</h3>}
        <ClampedText text={switcher.text} more="Show the whole post" className="text-sm text-graphite" />
      </div>
      {switcher.message !== undefined && (
        // A new draft replaces what the operator typed into the last one.
        <MessageDraft key={switcher.message.draftedAt} text={switcher.message.text} to={who} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          busy={busy('contacted')}
          onClick={() => run('contacted', () => contacted({ switcherId: switcher._id }), `Marked ${who} as contacted.`, true)}
        >
          Contacted
          <span className="sr-only"> {who}</span>
        </Button>
        {profileUrl !== null && (
          <ExternalLinkButton href={profileUrl}>
            Open {who}'s profile
            <ArrowSquareOutIcon aria-hidden size={12} />
          </ExternalLinkButton>
        )}
        {account === null && voices.length > 0 && <VoicePicker voices={voices} value={voiceId} onChange={setVoiceId} />}
        <Button
          busy={busy('draft')}
          onClick={() => run('draft', () => draftMessage({ switcherId: switcher._id, voiceId }), `Drafted a message to ${who}.`, false)}
        >
          {switcher.message === undefined ? 'Draft a message' : 'Draft again'}
        </Button>
        <Button variant="ghost" onClick={() => props.actions.later(`Let ${who} go.`, () => letGo({ switcherId: switcher._id }))}>
          Let go
          <span className="sr-only"> of {who}</span>
        </Button>
      </div>
      {account === null && (
        <p className="text-xs text-ash">
          {site} is {switcher.stuckWith.competitor}'s own forum, where you cannot answer: find {who} by their name to write to them.
        </p>
      )}
      {account !== null && profileUrl === null && <p className="text-xs text-ash">Write to them from their post.</p>}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </>
  )
}

/** Whose tone, rules and affiliation line a message to someone found with no account is in: one of the operator's accounts. */
function VoicePicker(props: {
  voices: OpenSwitcherData['voices']
  value: OpenSwitcherData['voices'][number]['_id'] | undefined
  onChange: (id: OpenSwitcherData['voices'][number]['_id']) => void
}) {
  const id = React.useId()
  return (
    <span className="flex w-full items-center gap-2 text-[13px] sm:w-auto">
      <label htmlFor={id} className="shrink-0 text-ash">
        In the tone of
      </label>
      <select
        id={id}
        value={props.value}
        onChange={(event) => {
          const voice = props.voices.find((candidate) => candidate._id === event.target.value)
          if (voice !== undefined) props.onChange(voice._id)
        }}
        className="h-9 min-w-0 flex-1 rounded-lg border border-fog bg-paper px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ash sm:flex-none"
      >
        {props.voices.map((voice) => (
          <option key={voice._id} value={voice._id}>
            {accountInWords(voice)}
          </option>
        ))}
      </select>
    </span>
  )
}

/** The drafted message, for the operator to change and copy; Stepradar sends nothing. */
function MessageDraft(props: { text: string; to: string }) {
  const [text, setText] = React.useState(props.text)
  const id = React.useId()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium">
        Message to {props.to}, to send yourself
      </label>
      <Textarea
        id={id}
        value={text}
        rows={5}
        maxLength={SWITCHER_MESSAGE_LIMIT * 2}
        className="bg-paper [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <CopyButton text={text} what={`your message to ${props.to}`} />
        <p className="text-xs text-ash">Many communities treat an unasked product message as spam: read their rules first.</p>
      </div>
    </div>
  )
}
