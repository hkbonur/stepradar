import { api } from '@stepradar/convex/_generated/api'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { ExtensionCard } from '@/components/extension-card'
import { ProductFields, ProfileFields, productDraft, productFields, productProblems, type ProductDraft } from '@/components/product-fields'
import { JobList, failedJobs } from '@/components/job-list'
import { Alert, Button, Card, Collapsible, ErrorLine, Mono, PageHeader, Skeleton } from '@/components/ui'
import { errorMessage } from '@/lib/errors'

export const Route = createFileRoute('/providers')({ component: ProvidersPage })

function ProvidersPage() {
  const status = useQuery(api.private.providers.status, {})
  if (!status) return <Skeleton className="h-96 rounded-xl" />
  const failed = failedJobs(status.recentJobs)
  return (
    <>
      <PageHeader title="Providers" lead="What reads each platform and drafts, and your product." />
      {status.mode === 'mock' ? (
        <Alert tone="info" title="Running in mock mode" className="mb-6">
          Signals, threads, drafts and numbers are generated, so the whole loop can be walked. Set <Mono>PROVIDERS_MODE=real</Mono> on the
          Convex deployment to switch.
        </Alert>
      ) : (
        <Alert tone="success" title="Running in real mode" className="mb-6">
          Your Claude session drafts, and the extension reads Reddit; while either is away, the work waits for it, never served from a mock.
        </Alert>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card
          title="Adapters"
          count={status.providers.length}
          flush
          footer={
            <Collapsible summary="Sources">
              <p>
                The researcher searches every platform whose platform reader can. Comments come from each account's items through its
                platform reader. What a platform reader cannot do is a step you take by hand.
              </p>
            </Collapsible>
          }
        >
          <div className="overflow-x-auto">
            <table className="card-table w-full text-sm">
              <thead className="bg-paper-tint text-xs text-ash">
                <tr className="text-left">
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 font-medium">Real adapter</th>
                </tr>
              </thead>
              <tbody>
                {status.providers.map((provider) => (
                  <tr key={provider.name} className="border-t border-mist">
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <Mono>{provider.name}</Mono>
                    </td>
                    <td className="py-2.5">
                      {provider.real}
                      {!provider.hasReal && <span className="ml-1 text-xs whitespace-nowrap text-ash">mock only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="min-w-0 space-y-6">
          <Card title="Your product" description="What every account promotes.">
            <WorkspaceForm />
          </Card>

          <ExtensionCard />

          <Card>
            <Collapsible
              summary="Recent jobs"
              count={status.recentJobs.length}
              defaultOpen={failed > 0}
              meta={failed > 0 && <span className="text-signal-red-deep">{failed} failed</span>}
            >
              <JobList jobs={status.recentJobs} />
            </Collapsible>
          </Card>
        </div>
      </div>
    </>
  )
}

const SAVED_FOR_MS = 2000

/** The form is in exactly one of these; "Saved" shows for a moment, then the form is idle again. */
type WorkspaceFormState = { status: 'idle' } | { status: 'saving' } | { status: 'saved' } | { status: 'error'; message: string }

/** The product the accounts promote. */
function WorkspaceForm() {
  const workspace = useQuery(api.private.workspace.get, {})
  if (workspace === undefined) return <Skeleton className="h-40" />
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  const saved = productDraft(workspace)
  // Keyed on what is saved, so a save from another tab or the setup refills the form.
  return <ProductForm key={Object.values(saved).join('\u0000')} saved={saved} />
}

function ProductForm(props: { saved: ProductDraft }) {
  const update = useMutation(api.private.workspace.update)
  const [draft, setDraft] = React.useState(props.saved)
  const [state, setState] = React.useState<WorkspaceFormState>({ status: 'idle' })
  const savedTimer = React.useRef<number | null>(null)
  const problems = productProblems(draft)
  const patch = (change: Partial<ProductDraft>) => {
    setDraft((current) => ({ ...current, ...change }))
    if (state.status === 'error') setState({ status: 'idle' })
  }
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state.status === 'saving' || problems.length > 0) return
    setState({ status: 'saving' })
    try {
      await update(productFields(draft))
      setState({ status: 'saved' })
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current)
      savedTimer.current = window.setTimeout(
        () => setState((current) => (current.status === 'saved' ? { status: 'idle' } : current)),
        SAVED_FOR_MS
      )
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <ProductFields value={draft} onChange={patch} invalid={problems.map((problem) => problem.field)} />
      <ProfileFields value={draft} onChange={patch} invalid={problems.map((problem) => problem.field)} />
      <ul aria-live="polite" className="space-y-1 text-xs text-signal-red-deep">
        {problems.map((problem) => (
          <li key={problem.message}>{problem.message}</li>
        ))}
      </ul>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" busy={state.status === 'saving'} disabled={problems.length > 0}>
          Save
        </Button>
        {state.status === 'saved' && <span className="text-xs text-ash">Saved</span>}
      </div>
    </form>
  )
}
