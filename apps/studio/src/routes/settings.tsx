import { api } from '@stepradar/convex/_generated/api'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { z } from 'zod'
import { LISTEN_COMMAND } from '@stepradar/shared'
import { ClaudeCodeCommands } from '@/components/claude-code'
import { CompetitorCommunitiesCard } from '@/components/competitor-communities'
import { ExtensionCard } from '@/components/extension-card'
import { BackToList, ListDetail, RowList } from '@/components/list-detail'
import { WritingGuidesCard } from '@/components/writing-guides'
import { ProductFields, ProfileFields, productDraft, productFields, productProblems, type ProductDraft } from '@/components/product-fields'
import { sessionTone } from '@/components/health'
import { Button, Card, Collapsible, ErrorLine, PageHeader, SavedNote, type SaveState, Skeleton, StatusLine } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'
import { SETTINGS_SECTIONS, type SettingsSection } from '@/lib/settings-sections'
import { useInbox, type Inbox } from '@/lib/use-inbox'
import { useNow } from '@/lib/use-now'

/** The open section, in the address, so the sidebar's line and a blocker open theirs. */
const searchSchema = z.object({ id: z.string().optional() })

export const Route = createFileRoute('/settings')({ component: SettingsPage, validateSearch: searchSchema })

/** The extension's clock steps a minute at a time, as its section's does. */
const CLOCK_MS = 60_000

/**
 * Settings (DESIGN.md, Settings): a list beside the one section open in it
 * (DESIGN.md, List and detail). First what Stepradar works with, the Claude
 * Code session that drafts for it and the Chrome extension that reads the
 * platforms, each row saying how it stands; then the product every account
 * promotes, the writing guides every draft follows, and the competitor
 * communities read for switchers. The sidebar's line and the extension's
 * blocker open their section (`?id=claude-code`, `?id=chrome-extension`).
 */
function SettingsPage() {
  const search = Route.useSearch()
  const status = useInbox()?.status
  const workspace = useQuery(api.private.workspace.get, {})
  const now = useNow(CLOCK_MS)
  const rows: { id: SettingsSection; title: string; meta: string }[] = [
    { id: SETTINGS_SECTIONS.session, title: 'Claude Code', meta: status === undefined ? CHECKING : sessionWords(status.session) },
    {
      id: SETTINGS_SECTIONS.extension,
      title: 'Chrome extension',
      meta: status === undefined ? CHECKING : extensionWords(status.extension.lastSeenAt, now),
    },
    { id: SETTINGS_SECTIONS.product, title: 'Your product', meta: workspace?.sponsorName ?? CHECKING },
    { id: SETTINGS_SECTIONS.guides, title: 'Writing guides', meta: 'The rules the writer follows' },
    { id: SETTINGS_SECTIONS.competitors, title: 'Competitor communities', meta: 'Their help forums, read for switchers' },
  ]
  const chosen = rows.find((row) => row.id === search.id)?.id
  // Claude Code opens by itself: nothing is drafted until a session listens.
  const open = chosen ?? SETTINGS_SECTIONS.session
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <PageHeader title="Settings" />
      <ListDetail
        label="Settings"
        chosen={chosen !== undefined}
        list={<RowList to="/settings" rows={rows} open={{ id: open, chosen: chosen !== undefined }} />}
        detail={
          <>
            <BackToList to="/settings">Every setting</BackToList>
            <Section id={open} />
          </>
        }
      />
    </div>
  )
}

/** A row's second line while what it says is still loading. */
const CHECKING = 'Checking…'

function sessionWords(session: Inbox['status']['session']): string {
  return session.listening ? 'A session listens now' : 'No session listens'
}

function extensionWords(lastSeenAt: number | null, now: number): string {
  return lastSeenAt === null ? 'It has never asked for work' : `Last asked for work ${relativeTime(lastSeenAt, now)}`
}

function Section(props: { id: SettingsSection }) {
  switch (props.id) {
    case SETTINGS_SECTIONS.session:
      return <ClaudeCodeCard />
    case SETTINGS_SECTIONS.extension:
      return <ExtensionCard />
    case SETTINGS_SECTIONS.product:
      return (
        <Card title="Your product" description="What every account promotes.">
          <WorkspaceForm />
        </Card>
      )
    case SETTINGS_SECTIONS.guides:
      return <WritingGuidesCard />
    case SETTINGS_SECTIONS.competitors:
      return <CompetitorCommunitiesCard />
  }
}

/** The product the accounts promote. */
function WorkspaceForm() {
  const workspace = useQuery(api.private.workspace.get, {})
  const session = useInbox()?.status.session
  if (workspace === undefined) return <Skeleton className="h-40" />
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  // A proposal asks the session, which in real mode waits minutes for one that does not listen; the fields stay the operator's.
  const cannotPropose =
    session?.needed === true && !session.listening
      ? `Proposals come from Claude Code: run ${LISTEN_COMMAND} in it, or fill these in yourself.`
      : undefined
  return <ProductForm saved={productDraft(workspace)} cannotPropose={cannotPropose} />
}

/**
 * The product's fields, saved together. "Saved" stays until the next edit;
 * what Stepradar kept (trimmed, the website with its scheme) refills the form.
 */
function ProductForm(props: { saved: ProductDraft; cannotPropose: string | undefined }) {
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
      <ProfileFields
        value={draft}
        onChange={patch}
        invalid={problems.map((problem) => problem.field)}
        cannotPropose={props.cannotPropose}
      />
      <ul aria-live="polite" className="space-y-1 text-xs text-signal-red-deep">
        {problems.map((problem) => (
          <li key={problem.message}>{problem.message}</li>
        ))}
      </ul>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <div className="flex items-center gap-3">
        {/* Primary once something changed; never disabled for being unchanged, which would drop its focus after a save. */}
        <Button
          type="submit"
          variant={Object.values(draft).join('\u0000') === savedKey ? 'outline' : 'primary'}
          busy={state.status === 'saving'}
          disabled={problems.length > 0}
        >
          Save
        </Button>
        <span aria-live="polite">{state.status === 'saved' && <SavedNote>{state.message}</SavedNote>}</span>
      </div>
    </form>
  )
}

/**
 * Claude Code (ADR 0010): whether a session listens for Stepradar now, as
 * the inbox reads it, then how to install the plugin once and the command
 * that has a session listen, folded while one listens.
 */
function ClaudeCodeCard() {
  const inbox = useInbox()
  const session = inbox?.status.session
  return (
    <Card title="Claude Code" description="Your own Claude Code session classifies, writes and judges for Stepradar, on your subscription.">
      {session === undefined && <Skeleton className="h-5 w-48" />}
      {session !== undefined && (
        <div className="space-y-4">
          <StatusLine tone={sessionTone(session)}>
            {session.listening ? (
              'A session listens now.'
            ) : (
              <>
                No session listens
                {session.lastSeenAt !== null && <span className="text-ash">; one last answered {relativeTime(session.lastSeenAt)}</span>}.
                {session.needed && ' Nothing is drafted until one does.'}
              </>
            )}
          </StatusLine>
          <div className="border-t border-mist pt-3">
            <Collapsible summary="Install the plugin and listen" defaultOpen={!session.listening}>
              <div className="pt-2">
                <ClaudeCodeCommands />
              </div>
            </Collapsible>
          </div>
        </div>
      )}
    </Card>
  )
}
