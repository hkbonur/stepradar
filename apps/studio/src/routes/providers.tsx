import { api } from '@stepradar/convex/_generated/api'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { ExtensionCard } from '@/components/extension-card'
import { LanguageModelCard } from '@/components/language-model-card'
import { NotificationSettings } from '@/components/notification-settings'
import { ProductFields, ProfileFields, productDraft, productFields, productProblems, type ProductDraft } from '@/components/product-fields'
import { JobList, failedJobs } from '@/components/job-list'
import { ProviderKeys } from '@/components/provider-keys'
import { Alert, Button, Card, Collapsible, ErrorLine, Field, Input, Mono, PageHeader, Pill, Skeleton } from '@/components/ui'
import { errorMessage } from '@/lib/errors'

export const Route = createFileRoute('/providers')({ component: ProvidersPage })

function ProvidersPage() {
  const status = useQuery(api.private.providers.status, {})
  if (!status) return <Skeleton className="h-96 rounded-xl" />
  const failed = failedJobs(status.recentJobs)
  return (
    <>
      <PageHeader
        title="Providers"
        lead="What reads each platform and drafts, your product and keys, and the devices that get notifications."
      />
      {status.mode === 'mock' ? (
        <Alert tone="info" title="Running in mock mode" className="mb-6">
          Signals, threads, drafts and numbers are generated, so the whole loop can be walked. Set <Mono>PROVIDERS_MODE=real</Mono> on the
          Convex deployment to switch, once your keys are set below.
        </Alert>
      ) : (
        <Alert tone="success" title="Running in real mode" className="mb-6">
          Each adapter below reads its platform with its key; one without its key fails by name, never served from a mock.
        </Alert>
      )}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card
          title="Adapters"
          count={status.providers.length}
          flush
          footer={
            <Collapsible summary="Where keys live and sources">
              <p>
                Your keys live in your Stepradar backend, set under Your keys; the web push keys live in the Convex deployment's
                environment. An adapter without its key fails loudly instead of pretending.
              </p>
              <p className="mt-1.5">
                The researcher searches every platform whose platform reader can, and the web through the web search. Comments come from
                each account's items through its platform reader. What a platform reader cannot do is a step you take by hand.
              </p>
            </Collapsible>
          }
        >
          <div className="overflow-x-auto">
            <table className="card-table w-full text-sm">
              <thead className="bg-paper-tint text-xs text-ash">
                <tr className="text-left">
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 pr-4 font-medium">Real adapter</th>
                  <th className="py-2 font-medium">Needs</th>
                </tr>
              </thead>
              <tbody>
                {status.providers.map((provider) => {
                  const missing = provider.needs.filter((key) => !status.keys[key as keyof typeof status.keys])
                  return (
                    <tr key={provider.name} className="border-t border-mist">
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <Mono>{provider.name}</Mono>
                      </td>
                      <td className="py-2.5 pr-4">
                        {provider.real}
                        {!provider.hasReal && <span className="ml-1 text-xs whitespace-nowrap text-ash">mock only</span>}
                      </td>
                      <td className="py-2.5">
                        <span className="flex flex-wrap gap-1">
                          {provider.needs.map((key) => (
                            <Pill key={key} tint={missing.includes(key) ? (status.mode === 'real' ? 'signal-red' : 'fog') : 'field-green'}>
                              {key}
                            </Pill>
                          ))}
                          {provider.needs.length === 0 && <span className="text-xs text-ash">no key</span>}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="min-w-0 space-y-6">
          <Card title="Your product" description="What every account promotes.">
            <WorkspaceForm />
          </Card>

          <Card title="Your keys" description="Stored in your Stepradar backend and never shown again: only the last four characters.">
            <ProviderKeys keys={status.providerKeys} />
          </Card>

          <LanguageModelCard />

          <ExtensionCard />

          <Card title="Notifications">
            <NotificationSettings />
          </Card>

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

/** The product the accounts promote, and where the studio lives for a platform's consent page to send you back to. */
function WorkspaceForm() {
  const workspace = useQuery(api.private.workspace.get, {})
  if (workspace === undefined) return <Skeleton className="h-40" />
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  const saved = productDraft(workspace)
  // Keyed on what is saved, so a save from another tab or the setup refills the form.
  return <ProductForm key={Object.values(saved).join('\u0000')} saved={saved} appUrl={workspace.appUrl} />
}

function ProductForm(props: { saved: ProductDraft; appUrl: string }) {
  const update = useMutation(api.private.workspace.update)
  const [draft, setDraft] = React.useState(props.saved)
  const [appUrl, setAppUrl] = React.useState(props.appUrl)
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
      await update({ ...productFields(draft), appUrl: appUrl.trim() })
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
      <Field label="Studio address" hint="Where a platform sends you back after you connect an account.">
        <Input name="appUrl" type="url" value={appUrl} onChange={(event) => setAppUrl(event.target.value)} />
      </Field>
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
