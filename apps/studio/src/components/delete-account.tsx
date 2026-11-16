import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { useNavigate } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import React from 'react'
import { Button, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'

type DeleteState = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/**
 * Delete an account behind an inline confirm step, not a modal: the button
 * opens the question under it and focus moves to Cancel, the safe answer.
 * Once deleted the page it stood on is gone, so the studio goes to Today.
 */
export function DeleteAccount(props: { accountId: Id<'accounts'>; title: string }) {
  const remove = useMutation(api.private.accounts.remove)
  const navigate = useNavigate()
  const [confirming, setConfirming] = React.useState(false)
  const [state, setState] = React.useState<DeleteState>({ status: 'idle' })
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const confirmId = React.useId()
  const cancel = () => {
    setConfirming(false)
    setState({ status: 'idle' })
    triggerRef.current?.focus()
  }
  const confirm = async () => {
    setState({ status: 'saving' })
    try {
      await remove({ accountId: props.accountId })
      await navigate({ to: '/' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <div className="mb-4 flex flex-col items-end gap-2">
      <Button
        ref={triggerRef}
        size="sm"
        variant="destructive"
        aria-expanded={confirming}
        aria-controls={confirming ? confirmId : undefined}
        onClick={() => setConfirming((open) => !open)}
      >
        Delete account
      </Button>
      {confirming && (
        <div id={confirmId} className="flex max-w-[26rem] flex-col items-end gap-2 text-right">
          <p className="text-xs">
            Delete {props.title} from Stepradar, with its drafts, replies, posts, signals, memory, chat and numbers? This cannot be undone.
            The account on its platform stays as it is; only Stepradar forgets it.
          </p>
          <div className="flex gap-2">
            {/* Focus lands on the safe answer, so an Enter pressed out of habit deletes nothing. */}
            <Button size="sm" variant="ghost" autoFocus onClick={cancel}>
              Cancel
            </Button>
            <Button size="sm" variant="destructive" busy={state.status === 'saving'} onClick={confirm}>
              Delete account
            </Button>
          </div>
          {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
        </div>
      )}
    </div>
  )
}
