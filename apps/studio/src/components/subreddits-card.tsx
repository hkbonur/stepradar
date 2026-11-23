import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { LISTENS_IN_MAX } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { Button, Card, ErrorLine, Field, Input } from '@/components/ui'
import { errorMessage } from '@/lib/errors'

/** The form is in exactly one of these; a save remounts it with the names as Stepradar kept them, which is its confirmation. */
type SubredditsState = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/** The subreddits a Reddit account listens in (ADR 0009): the extension reads each one every hour. */
export function SubredditsCard(props: { account: Doc<'accounts'> }) {
  if (props.account.platform !== 'reddit') return null
  const listensIn = props.account.listensIn ?? []
  return (
    <Card title="Subreddits" description={`Where it listens: Stepradar's extension reads each one every hour, ${LISTENS_IN_MAX} at most.`}>
      {/* Keyed on what is saved, so a save from another tab refills the form. */}
      <SubredditsForm key={listensIn.join(',')} accountId={props.account._id} saved={listensIn} />
    </Card>
  )
}

function SubredditsForm(props: { accountId: Doc<'accounts'>['_id']; saved: string[] }) {
  const setListensIn = useMutation(api.private.accounts.setListensIn)
  const [text, setText] = React.useState(props.saved.map((name) => `r/${name}`).join(', '))
  const [state, setState] = React.useState<SubredditsState>({ status: 'idle' })
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await setListensIn({ accountId: props.accountId, communities: text.split(/[\s,]+/) })
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <Field label="Subreddits" hint="Names, r/name or links, separated by commas.">
        <Input name="subreddits" value={text} placeholder="r/n8n, r/nocode" onChange={(event) => setText(event.target.value)} />
      </Field>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <Button type="submit" variant="primary" size="sm" busy={state.status === 'saving'}>
        Save
      </Button>
    </form>
  )
}
