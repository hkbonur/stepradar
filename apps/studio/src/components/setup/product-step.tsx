import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { useMutation } from 'convex/react'
import React from 'react'
import {
  ProductFields,
  ProfileFields,
  emptyProduct,
  productDraft,
  productFields,
  productProblems,
  type ProductDraft,
} from '@/components/product-fields'
import { Button, ErrorLine, type FormState } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { browserTimezone } from '@/lib/format'
import { StepCard } from './setup-frame'

/**
 * Step 2, the product (CONTEXT.md, Sponsor): its name, website and pitch,
 * and the competitors and search terms a proposal fills in from the website.
 * Continue makes the workspace, in the timezone of the operator's computer,
 * or saves the product again when the step is opened a second time.
 */
export function ProductStep(props: {
  workspace: Doc<'workspaces'> | null
  cannotPropose: boolean
  onBack?: () => void
  onDone: () => void
}) {
  const create = useMutation(api.private.workspace.create)
  const update = useMutation(api.private.workspace.update)
  const formId = React.useId()
  const [draft, setDraft] = React.useState<ProductDraft>(() => (props.workspace === null ? emptyProduct() : productDraft(props.workspace)))
  // Problems show once the operator tried to go on, so a blank form never opens red.
  const [tried, setTried] = React.useState(false)
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const problems = tried ? productProblems(draft) : []
  const patch = (change: Partial<ProductDraft>) => {
    setDraft((current) => ({ ...current, ...change }))
    if (state.status === 'error') setState({ status: 'idle' })
  }
  const save = async () => {
    setTried(true)
    if (state.status === 'saving' || productProblems(draft).length > 0) return
    setState({ status: 'saving' })
    try {
      if (props.workspace === null) await create({ ...productFields(draft), timezone: browserTimezone() })
      else await update(productFields(draft))
      props.onDone()
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const invalid = problems.map((problem) => problem.field)
  return (
    <StepCard
      title="Your product"
      lead="The product you want customers for. Stepradar reads its website once and proposes what to listen for."
      onBack={props.onBack}
      actions={
        <Button type="submit" form={formId} variant="primary" busy={state.status === 'saving'}>
          Continue
        </Button>
      }
    >
      <form
        id={formId}
        noValidate
        className="space-y-6"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <ProductFields value={draft} onChange={patch} invalid={invalid} />
        <div className="border-t border-mist pt-6">
          <ProfileFields
            value={draft}
            onChange={patch}
            invalid={invalid}
            cannotPropose={
              props.cannotPropose
                ? 'Proposals come from Claude Code, which is not listening: run /stepradar:listen in it, or fill these in yourself.'
                : undefined
            }
          />
        </div>
        <div aria-live="polite" className="space-y-1">
          {problems.map((problem) => (
            <p key={problem.message} className="text-xs text-signal-red-deep">
              {problem.message}
            </p>
          ))}
          {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
        </div>
      </form>
    </StepCard>
  )
}
