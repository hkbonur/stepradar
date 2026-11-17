import { api } from '@stepradar/convex/_generated/api'
import { communityLabel, type PlatformPlace, type SkipWhy } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import React from 'react'
import { LIST_CARD, NewMark, UndoRow } from './list-card'
import { SkipWhyPicker, ThreadQuote, type ReplyRow } from './reply-editor'
import { Button, ErrorLine, ExternalLinkButton, Field, Textarea } from './ui'
import { useCardActions } from '@/lib/use-card-actions'
import { useKeptText } from '@/lib/use-kept-text'

/**
 * A thread the web search found where nothing reads it whole (ADR 0008): its
 * title and the search engine's few lines, why the classifier kept it, and a
 * link to open it. The writer never drafts from those lines, so the operator
 * pastes the post and the answers under it, with the subreddit's rules on
 * Reddit when Stepradar cannot read them, and Draft a reply hands it to the
 * writer. Skip asks why, like a draft's.
 */
export function FoundCard(props: {
  reply: ReplyRow
  place: PlatformPlace
  heading?: React.ReactNode
  isNew: boolean
  onDone: (message: string, focusStatus: boolean) => void
}) {
  const paste = useAction(api.private.replies.pasteThread)
  const skip = useMutation(api.private.replies.skip)
  const [text, setText, forgetText] = useKeptText(`found-text:${props.reply._id}`, '')
  const [rules, setRules, forgetRules] = useKeptText(`found-rules:${props.reply._id}`, '')
  const [askingWhy, setAskingWhy] = React.useState(false)
  const card = React.useRef<HTMLElement>(null)
  const actions = useCardActions<'paste' | 'skip'>(card, props.onDone)
  const forget = () => {
    forgetText()
    forgetRules()
  }
  const community = props.reply.thread.community
  const label = community === null ? 'Thread found on the web' : `Thread in ${communityLabel(props.place.platform, community)}`
  if (actions.leaving !== null) {
    return <UndoRow ref={card} label={label} message={actions.leaving} busy={actions.busy('skip')} onUndo={actions.undo} />
  }
  const draft = () =>
    void actions.run(
      'paste',
      () =>
        paste({
          accountId: props.reply.accountId,
          url: props.reply.thread.url,
          text,
          rules: rules.trim() === '' ? undefined : rules,
        }).then(forget),
      'The writer is drafting a reply to the thread you pasted. It waits under Replies to post once written.'
    )
  const skipFor = (why: SkipWhy) => {
    setAskingWhy(false)
    actions.later('skip', `Skipped: ${label}.`, () => skip({ replyId: props.reply._id, why }).then(forget))
  }
  return (
    <article ref={card} tabIndex={-1} aria-label={label} className={LIST_CARD}>
      <div className="card-pad space-y-3">
        {(props.heading !== undefined || props.isNew) && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
            {props.heading ?? <span />}
            {props.isNew && <NewMark />}
          </div>
        )}
        <ThreadQuote reply={props.reply} platform={props.place.platform} />
        <p className="text-xs text-graphite">
          <span className="font-medium">Why it was kept:</span> {props.reply.fit.reason}
        </p>
        <Field
          label="The thread, pasted"
          hint="Open it, then paste the post and the answers under it: the writer drafts from the whole thread, never from the lines above."
        >
          <Textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              actions.clearError()
            }}
            rows={4}
          />
        </Field>
        {props.place.platform === 'reddit' && (
          <Field label="The subreddit's rules" hint="Optional. Paste them when Stepradar says it cannot read them.">
            <Textarea value={rules} onChange={(event) => setRules(event.target.value)} rows={2} />
          </Field>
        )}
        {actions.state.status === 'error' && <ErrorLine>{actions.state.message}</ErrorLine>}
      </div>
      <div className="card-band space-y-2">
        <div className="flex flex-wrap items-start gap-2">
          <ExternalLinkButton href={props.reply.thread.url} size="sm" variant="ghost">
            Open thread
            <ArrowSquareOutIcon aria-hidden size={12} />
          </ExternalLinkButton>
          <Button size="sm" variant="primary" busy={actions.busy('paste')} disabled={text.trim() === ''} onClick={draft}>
            Draft a reply
          </Button>
          <Button size="sm" variant="ghost" className="sm:ml-2" aria-expanded={askingWhy} onClick={() => setAskingWhy((asking) => !asking)}>
            Skip
            <span className="sr-only">: {label}</span>
          </Button>
        </div>
        {askingWhy && <SkipWhyPicker question="Why skip this thread?" onPick={skipFor} onCancel={() => setAskingWhy(false)} />}
      </div>
    </article>
  )
}
