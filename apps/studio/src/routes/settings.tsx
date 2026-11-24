import { api } from '@stepradar/convex/_generated/api'
import { LISTEN_COMMAND } from '@stepradar/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { CopyCommand } from '@/components/copy-button'
import { ExtensionCard } from '@/components/extension-card'
import { ProductFields, ProfileFields, productDraft, productFields, productProblems, type ProductDraft } from '@/components/product-fields'
import { Button, Card, ErrorLine, PageHeader, SavedNote, type SaveState, Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'
import { useInbox } from '@/lib/use-inbox'

export const Route = createFileRoute('/settings')({ component: SettingsPage })

/** What installs Stepradar's plugin in Claude Code, run once from the folder Stepradar is in (CLAUDE.md). */
const PLUGIN_INSTALL = ['claude plugin marketplace add ./', 'claude plugin install stepradar@stepradar'] as const

/**
 * Settings (DESIGN.md, Settings): the product every account promotes, the
 * Claude Code session that drafts for Stepradar, and the Chrome extension
 * that reads Reddit.
 */
function SettingsPage() {
  return (
    <div className="max-w-[52rem]">
      <PageHeader title="Settings" />
      <div className="space-y-6">
        <Card title="Your product" description="What every account promotes.">
          <WorkspaceForm />
        </Card>
        <ClaudeCodeCard />
        <ExtensionCard />
      </div>
    </div>
  )
}

/** The product the accounts promote. */
function WorkspaceForm() {
  const workspace = useQuery(api.private.workspace.get, {})
  if (workspace === undefined) return <Skeleton className="h-40" />
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  return <ProductForm saved={productDraft(workspace)} />
}

/**
 * The product's fields, saved together. "Saved" stays until the next edit;
 * what Stepradar kept (trimmed, the website with its scheme) refills the form.
 */
function ProductForm(props: { saved: ProductDraft }) {
  const update = useMutation(api.private.workspace.update)
  const savedKey = Object.values(props.saved).join('\u0000')
  const [draft, setDraft] = React.useState(props.saved)
  // What the form last took from the backend; null after a save, so it takes what Stepradar kept, even unchanged.
  const [shown, setShown] = React.useState<string | null>(savedKey)
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  // What is saved changed (this save, another tab's or the setup's): the form shows it, and "Saved" stays.
  if (shown !== savedKey) {
    setShown(savedKey)
    setDraft(props.saved)
  }
  const problems = productProblems(draft)
  const patch = (change: Partial<ProductDraft>) => {
    setDraft((current) => ({ ...current, ...change }))
    if (state.status !== 'saving') setState({ status: 'idle' })
  }
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (state.status === 'saving' || problems.length > 0) return
    setState({ status: 'saving' })
    try {
      await update(productFields(draft))
      setShown(null)
      setState({ status: 'saved', message: 'Saved' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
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
        <span aria-live="polite">{state.status === 'saved' && <SavedNote>{state.message}</SavedNote>}</span>
      </div>
    </form>
  )
}

/**
 * Claude Code (ADR 0010): whether a session listens for Stepradar now, as
 * the inbox reads it, how to install the plugin once, and the command that
 * has a session listen.
 */
function ClaudeCodeCard() {
  const inbox = useInbox()
  const session = inbox?.status.session
  return (
    <Card title="Claude Code" description="Your own Claude Code session classifies, writes and judges for Stepradar, on your subscription.">
      {session === undefined && <Skeleton className="h-5 w-48" />}
      {session !== undefined && (
        <p className="flex items-center gap-2 text-sm">
          <span
            aria-hidden
            className={cn('size-2 shrink-0 rounded-full', {
              'bg-field-green': session.listening,
              'bg-alert-amber': !session.listening && session.needed,
              'bg-fog': !session.listening && !session.needed,
            })}
          />
          {session.listening && <span>A session listens now.</span>}
          {!session.listening && (
            <span>
              No session listens
              {session.lastSeenAt !== null && <span className="text-ash">; one last answered {relativeTime(session.lastSeenAt)}</span>}.
              {session.needed && ' Nothing is drafted until one does.'}
            </span>
          )}
        </p>
      )}
      <ol className="mt-4 space-y-4 border-t border-mist pt-4 text-sm">
        <li className="space-y-2">
          <p>
            <span className="font-medium">Install the plugin, once,</span>{' '}
            <span className="text-graphite">from the folder Stepradar is in:</span>
          </p>
          {PLUGIN_INSTALL.map((command) => (
            <CopyCommand key={command} command={command} />
          ))}
        </li>
        <li className="space-y-2">
          <p>
            <span className="font-medium">Then, in Claude Code,</span>{' '}
            <span className="text-graphite">run this and keep it running: it answers for Stepradar's agents.</span>
          </p>
          <CopyCommand command={LISTEN_COMMAND} />
        </li>
      </ol>
    </Card>
  )
}
