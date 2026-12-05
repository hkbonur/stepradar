import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import type { Platform } from '@stepradar/shared'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import React from 'react'
import { z } from 'zod'
import { AccountStep } from '@/components/setup/account-step'
import { ClaudeCodeStep } from '@/components/setup/claude-code-step'
import { ExtensionStep } from '@/components/setup/extension-step'
import { FirstListenStep } from '@/components/setup/first-listen-step'
import { ListenWhereStep } from '@/components/setup/listen-where-step'
import { ProductStep } from '@/components/setup/product-step'
import { BackToInbox, MockModeNote, SetupFrame, type SetupProgress } from '@/components/setup/setup-frame'
import { Skeleton } from '@/components/ui'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'
import {
  ADD_ACCOUNT_STEPS,
  SETUP_STEPS,
  currentStep,
  readSkipped,
  stepAfter,
  stepBefore,
  stepState,
  writeSkipped,
  type SetupFacts,
  type SetupStep,
  type Skippable,
} from '@/lib/setup-step'

// `add`: the sidebar's Add account runs the account steps for one more account; `account` is the account the steps
// are about once created, so its last steps survive a reload.
const searchSchema = z.object({
  add: z.boolean().optional().catch(undefined),
  account: z.string().optional().catch(undefined),
})

export const Route = createFileRoute('/setup')({ component: SetupPage, validateSearch: searchSchema })

/** How often the setup reads its clock again, so a session gone quiet shows as gone within it. */
const SETUP_CLOCK_MS = 15_000

/**
 * The setup (DESIGN.md, Setup; CONTEXT.md, Setup): six steps, each checked
 * before the next, opened on the first one still to do as worked out from
 * what Stepradar sees (lib/setup-step.ts), so the operator resumes where
 * they stopped. What they skipped is kept in this browser. Add account runs
 * the account steps for one more account, the extension's among them for a
 * Reddit, X or LinkedIn account (lib/setup-step.ts `stepAfter`), then goes
 * back to the inbox.
 */
function SetupPage() {
  const search = Route.useSearch()
  const now = Math.floor(useNow(SETUP_CLOCK_MS) / SETUP_CLOCK_MS) * SETUP_CLOCK_MS
  const add = search.add === true
  const workspace = useQuery(api.private.workspace.get, {})
  const progress = useStableQuery(api.private.setup.progress, {
    now,
    ...(search.account === undefined ? {} : { accountId: search.account }),
  })
  if (workspace === undefined || progress === undefined) return <Skeleton className="h-96 rounded-xl" />
  // Add account is about the account it created, once the answer is about it; until then about none, not the first run's.
  const account = add && progress.account?._id !== search.account ? null : progress.account
  return <SetupSteps add={add} workspace={workspace} progress={{ ...progress, account }} now={now} />
}

function SetupSteps(props: { add: boolean; workspace: Doc<'workspaces'> | null; progress: SetupProgress; now: number }) {
  const navigate = useNavigate({ from: '/setup' })
  const { progress } = props
  // What the first run skipped; Add account keeps its own skips, so it asks for the extension again for a Reddit, X or LinkedIn account.
  const [firstRunSkipped] = React.useState<Skippable[]>(readSkipped)
  const [skipped, setSkipped] = React.useState<Skippable[]>(props.add ? [] : firstRunSkipped)
  // The step the operator opened; until they open one, the first still to do.
  const [opened, setOpened] = React.useState<SetupStep | null>(null)
  const steps: readonly SetupStep[] = props.add ? ADD_ACCOUNT_STEPS : SETUP_STEPS
  const facts: SetupFacts = {
    product: progress.product,
    // In mock mode nothing asks the session, so the step needs none.
    sessionSeen: progress.session.lastSeenAt !== null || !progress.session.needed,
    extensionSeen: progress.extension.lastClaimAt !== null,
    account:
      progress.account === null
        ? null
        : { platform: progress.account.platform, listensIn: progress.account.listensIn.length, listened: progress.account.listened },
  }
  const derived = currentStep(steps, facts, skipped)
  const step = opened ?? derived
  // Opened at once: a step that becomes done while it is open (a session connecting) stays open until Continue.
  if (opened === null) setOpened(derived)
  const at = steps.indexOf(step)
  const reachUpTo = Math.max(steps.indexOf(derived), at)
  const entries = steps.map((candidate, index) => {
    const state = stepState(candidate, facts, skipped)
    return { step: candidate, state, reachable: index <= reachUpTo || state !== 'todo' }
  })
  const previous = stepBefore(steps, step, facts, skipped)
  const onBack = previous === undefined ? undefined : () => setOpened(previous)
  const next = () => setOpened(stepAfter(steps, step, facts, skipped))
  const skip = (what: Skippable) => {
    const kept = [...new Set([...skipped, what])]
    setSkipped(kept)
    if (!props.add) writeSkipped(kept)
    setOpened(stepAfter(steps, step, facts, kept))
  }
  // The inbox, opened on the first draft when there is one; Add account's filtered to the account it made.
  const finish = (item?: Id<'replies'>) =>
    void navigate({
      to: '/',
      search: {
        ...(props.add && progress.account !== null ? { account: progress.account._id } : {}),
        ...(item === undefined ? {} : { item }),
      },
    })

  return (
    <SetupFrame
      title={props.add ? 'Add an account' : 'Stepradar setup'}
      steps={entries}
      current={step}
      onOpen={setOpened}
      aside={
        props.add ? (
          <BackToInbox />
        ) : (
          'Each step checks itself. Keep pnpm stepradar running in its terminal; you can leave and come back, and Stepradar remembers where you stopped.'
        )
      }
    >
      {progress.mode === 'mock' && <MockModeNote />}
      <CurrentStep
        // Each step starts from what is saved, and its heading takes focus as it opens.
        key={step}
        step={step}
        workspace={props.workspace}
        progress={progress}
        now={props.now}
        done={stepState(step, facts, skipped) === 'done'}
        forumsOnly={(props.add ? firstRunSkipped : skipped).includes('extension')}
        add={props.add}
        onBack={onBack}
        onDone={next}
        onSkip={skip}
        onCreated={(accountId, platform) => {
          void navigate({ search: (current) => ({ ...current, account: accountId }), replace: true })
          // The answer is not about the new account yet: the next step is worked out from where it takes part.
          setOpened(stepAfter(steps, step, { ...facts, account: { platform, listensIn: 0, listened: false } }, skipped))
        }}
        onOpenExtension={steps.includes('extension') ? () => setOpened('extension') : undefined}
        onFinish={finish}
      />
    </SetupFrame>
  )
}

function CurrentStep(props: {
  step: SetupStep
  workspace: Doc<'workspaces'> | null
  progress: SetupProgress
  now: number
  /** Whether Stepradar sees the step taken: Continue goes on from it, though the session or Chrome is closed now. */
  done: boolean
  forumsOnly: boolean
  /** Add account, not the first run. */
  add: boolean
  onBack: (() => void) | undefined
  onDone: () => void
  onSkip: (what: Skippable) => void
  onCreated: (accountId: Id<'accounts'>, platform: Platform) => void
  onOpenExtension: (() => void) | undefined
  onFinish: (item?: Id<'replies'>) => void
}) {
  const { progress } = props
  const account = progress.account
  const sponsorName = props.workspace?.sponsorName ?? ''
  // A proposal asks the session, which in real mode waits minutes for one that does not listen; the fields stay the operator's.
  const cannotPropose = progress.session.needed && !progress.session.listening
  switch (props.step) {
    case 'product':
      return <ProductStep workspace={props.workspace} cannotPropose={cannotPropose} onBack={props.onBack} onDone={props.onDone} />
    case 'session':
      return (
        <ClaudeCodeStep
          done={props.done}
          needed={progress.session.needed}
          listening={progress.session.listening}
          lastSeenAt={progress.session.lastSeenAt}
          now={props.now}
          onBack={props.onBack}
          onDone={props.onDone}
          onSkip={() => props.onSkip('session')}
        />
      )
    case 'extension':
      return (
        <ExtensionStep
          done={props.done}
          now={props.now}
          skipLabel={props.add ? 'Set it up later' : 'I only use forums'}
          onBack={props.onBack}
          onDone={props.onDone}
          onSkip={() => props.onSkip('extension')}
        />
      )
    case 'account':
      return (
        <AccountStep
          accountId={account?._id ?? null}
          sponsorName={sponsorName}
          cannotPropose={cannotPropose}
          forumsOnly={props.forumsOnly}
          onBack={props.onBack}
          onCreated={props.onCreated}
          onDone={props.onDone}
        />
      )
    case 'listensWhere':
      if (account === null) return null
      return <ListenWhereStep accountId={account._id} sponsorName={sponsorName} onBack={props.onBack} onDone={props.onDone} />
    case 'firstListen':
      if (account === null) return null
      return (
        <FirstListenStep
          account={account}
          mode={progress.mode}
          session={progress.session}
          extensionLastClaimAt={progress.extension.lastClaimAt}
          now={props.now}
          onBack={props.onBack}
          onOpenExtension={props.onOpenExtension}
          onFinish={props.onFinish}
        />
      )
  }
}
