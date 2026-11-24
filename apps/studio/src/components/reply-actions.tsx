import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import { SKIP_WHYS, SKIP_WHY_LABELS, handleOf, type Platform, type SkipWhy } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { studioKey } from '@/lib/studio-key'

/**
 * What the inbox's open item (components/open-item.tsx) does with a reply
 * draft besides editing it: Post to Reddit, which has the extension post it
 * (ADR 0009), and the reasons to skip one; and who a reply answers, as the
 * studio names them.
 */

/** Who a reply answers, as the studio names them: the author's handle, or the thread where the link named nobody. */
export function answering(thread: Pick<Doc<'replies'>['thread'], 'author'>, platform: Platform): string {
  return thread.author === null ? 'the thread' : handleOf({ platform, handle: thread.author.handle })
}

export type PostingState = NonNullable<FunctionReturnType<typeof api.private.posting.states>>['posting'][string]

/** Why Submit did not post, if it did not: this click's refusal first, else the extension's last failure. */
function failureOf(state: SubmitState, posting: PostingState | undefined): string | null {
  if (state.status === 'error') return state.message
  if (posting?.kind === 'failed') return `Could not post: ${posting.error}`
  return null
}

/** Submit's own state in this card: idle, sending the click, or refused with why. */
type SubmitState = { status: 'idle' } | { status: 'sending' } | { status: 'error'; message: string }

/**
 * Submit (ADR 0009, decision 5): the extension posts the draft as edited.
 * It shows Posting… until the extension answers, when the draft leaves the
 * list as posted, and why when Reddit refused it, so it can be pressed again.
 */
export function PostToReddit(props: {
  /** Small in a card's band; full size in the inbox's open item. */
  size?: 'sm' | 'md'
  replyId: Id<'replies'>
  text: string
  author: string
  disabled: boolean
  state: PostingState | undefined
  onPosted: () => void
}) {
  const claim = useMutation(api.private.posting.claimStudioKey)
  const submit = useMutation(api.private.posting.submit)
  const [state, setState] = React.useState<SubmitState>({ status: 'idle' })
  const send = async () => {
    setState({ status: 'sending' })
    const key = await studioKey(claim)
    if (key.kind === 'elsewhere') {
      setState({
        status: 'error',
        message:
          'This browser does not hold the studio key, so it cannot post. Use the browser that first opened the studio, or run `npx convex run internal/posting:resetStudioKey` and reload.',
      })
      return
    }
    try {
      await submit({ replyId: props.replyId, text: props.text, key: key.key })
      props.onPosted()
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const posting = props.state?.kind === 'posting'
  const failed = failureOf(state, props.state)
  return (
    <>
      <Button
        size={props.size ?? 'sm'}
        variant="primary"
        busy={state.status === 'sending' || posting}
        disabled={props.disabled}
        onClick={() => void send()}
      >
        {posting ? 'Posting…' : 'Post to Reddit'}
        <span className="sr-only">: your reply to {props.author}</span>
      </Button>
      {failed !== null && (
        <div className="basis-full">
          <ErrorLine>{failed}</ErrorLine>
        </div>
      )}
    </>
  )
}

/**
 * Why the operator passes on a found thread: one press each, the
 * first focused, and Keep it to close the question. Not a customer teaches
 * the classifier; the others only say why.
 */
export function SkipWhyPicker(props: { question: string; onPick: (why: SkipWhy) => void; onCancel: () => void }) {
  const id = React.useId()
  return (
    <div role="group" aria-labelledby={id} className="flex flex-wrap items-center gap-2">
      <span id={id} className="text-xs text-graphite">
        {props.question}
      </span>
      {SKIP_WHYS.map((why, index) => (
        // The first reason takes focus, so the keyboard answers where Skip was pressed.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        <Button key={why} size="sm" variant="outline" autoFocus={index === 0} onClick={() => props.onPick(why)}>
          {SKIP_WHY_LABELS[why]}
        </Button>
      ))}
      <Button size="sm" variant="ghost" onClick={props.onCancel}>
        Keep it
      </Button>
    </div>
  )
}
