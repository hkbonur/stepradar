import { api } from '@stepradar/convex/_generated/api'
import { Link } from '@tanstack/react-router'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { CopyCommand } from '@/components/copy-button'
import { Alert, Button, Collapsible } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { SetupStep, StepState } from '@/lib/setup-step'

/** The setup as Stepradar sees it (core/setup.ts). */
export type SetupProgress = FunctionReturnType<typeof api.private.setup.progress>

/** The account the last steps are about, as the setup query reads it. */
export type SetupAccount = NonNullable<SetupProgress['account']>

const STEP_LABELS: Record<SetupStep, { title: string; hint: string }> = {
  product: { title: 'Your product', hint: 'Name, website, what it does' },
  session: { title: 'Claude Code', hint: 'The plugin and /stepradar:listen' },
  extension: { title: 'Chrome extension', hint: 'Reads Reddit, X and LinkedIn' },
  account: { title: 'Your account', hint: 'Who replies, and how' },
  listensWhere: { title: 'Where to listen', hint: 'Subreddits, or your forum' },
  firstListen: { title: 'First listen', hint: 'See what it finds' },
}

/**
 * The setup's page (DESIGN.md, Setup): the steps in a column at the left,
 * each with its number or a check, and the current step in a card beside
 * them. A done or skipped step, and the first one still to do, can be
 * opened again; the steps after it wait. On a phone the steps are a row of
 * marks above the card.
 */
export function SetupFrame(props: {
  /** "Stepradar setup", or what Add account calls it. */
  title: string
  steps: readonly { step: SetupStep; state: StepState; reachable: boolean }[]
  current: SetupStep
  onOpen: (step: SetupStep) => void
  /** Under the steps: the line that the setup resumes, or the way back to the inbox. */
  aside: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-6 md:flex-row md:items-start md:gap-10">
      <aside className="flex shrink-0 flex-col gap-4 md:sticky md:top-10 md:w-64">
        <div className="flex items-center gap-2">
          <span aria-hidden className="flex size-5 items-center justify-center rounded-[6px] bg-ink">
            <span className="size-2 rounded-full bg-field-green" />
          </span>
          <span className="font-semibold tracking-tight">{props.title}</span>
        </div>
        <nav aria-label="Setup steps">
          <ol className="-ml-2 flex md:ml-0 md:flex-col md:gap-0.5">
            {props.steps.map((entry, index) => (
              <li key={entry.step}>
                <StepButton
                  number={index + 1}
                  step={entry.step}
                  state={entry.state}
                  current={entry.step === props.current}
                  reachable={entry.reachable}
                  onOpen={() => props.onOpen(entry.step)}
                />
              </li>
            ))}
          </ol>
        </nav>
        <div className="hidden text-xs text-ash md:block">{props.aside}</div>
      </aside>
      <div className="min-w-0 flex-1">
        {props.children}
        <div className="mt-4 text-xs text-ash md:hidden">{props.aside}</div>
      </div>
    </div>
  )
}

function StepButton(props: {
  number: number
  step: SetupStep
  state: StepState
  current: boolean
  reachable: boolean
  onOpen: () => void
}) {
  const label = STEP_LABELS[props.step]
  const said = { done: ', done', skipped: ', skipped', todo: '' }[props.state]
  return (
    <button
      type="button"
      disabled={!props.reachable}
      aria-current={props.current ? 'step' : undefined}
      aria-label={`Step ${props.number}, ${label.title}${said}`}
      title={label.title}
      onClick={props.onOpen}
      className={cn(
        // On a phone the step is its mark alone, in a 40px target a finger can hit.
        'flex items-center justify-center rounded-[10px] text-left transition-colors duration-150 ease-out-quint outline-none focus-visible:ring-2 focus-visible:ring-ash disabled:cursor-default max-md:size-10 md:w-full md:items-start md:justify-start md:gap-3 md:px-3 md:py-2.5',
        {
          'md:bg-paper md:shadow-[0_0_0_1px_var(--color-hairline-strong)]': props.current,
          'enabled:hover:bg-hairline-strong': !props.current,
        }
      )}
    >
      <StepMark number={props.number} state={props.state} current={props.current} />
      <span className="hidden min-w-0 flex-col md:flex">
        <span className={cn('font-medium', { 'text-ink': props.current, 'text-graphite': !props.current })}>{label.title}</span>
        <span className="text-xs text-ash">{props.state === 'skipped' ? 'Skipped for now' : label.hint}</span>
      </span>
    </button>
  )
}

/** A step's mark: always its number, so the steps count without a gap; green once done, ink while it is the current one. */
function StepMark(props: { number: number; state: StepState; current: boolean }) {
  return (
    <span
      aria-hidden
      className={cn('tabular flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold', {
        'bg-ink text-paper': props.current,
        'bg-field-green text-paper': !props.current && props.state === 'done',
        'bg-mist text-graphite': !props.current && props.state !== 'done',
        'ring-2 ring-ink ring-offset-2 ring-offset-canvas md:ring-0 md:ring-offset-0': props.current,
      })}
    >
      {props.number}
    </span>
  )
}

/**
 * One step in its card: the step's name as its heading, which takes focus
 * when the step opens, one graphite line on why it is asked, the step's
 * fields, and its buttons in a band under a mist rule: Back at the left, the
 * way on at the right. A step whose fields submit on Enter wraps them in a
 * form of its own, and its Continue names that form (`form=`), since a
 * step can hold forms that save on their own, which cannot nest.
 */
export function StepCard(props: {
  title: string
  lead: React.ReactNode
  children: React.ReactNode
  actions: React.ReactNode
  onBack?: () => void
}) {
  const ref = React.useRef<HTMLHeadingElement>(null)
  const headingId = React.useId()
  React.useEffect(() => ref.current?.focus(), [])
  return (
    <section aria-labelledby={headingId} className="surface">
      <div className="space-y-6 p-5 sm:p-8">
        <div>
          <h1 id={headingId} ref={ref} tabIndex={-1} className="text-metric text-balance outline-none">
            {props.title}
          </h1>
          <p className="mt-1.5 max-w-[60ch] text-graphite">{props.lead}</p>
        </div>
        {props.children}
      </div>
      <div className="flex flex-wrap-reverse items-center justify-between gap-3 border-t border-mist px-5 py-4 sm:px-8">
        <div>
          {props.onBack !== undefined && (
            <Button variant="ghost" onClick={props.onBack}>
              Back
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">{props.actions}</div>
      </div>
    </section>
  )
}

/** A quiet way past a step, under the operator's own say ("Skip for now", "I only use forums"). */
export function QuietButton(props: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="rounded-sm text-sm text-ash underline decoration-fog underline-offset-2 outline-none hover:text-ink hover:decoration-ink focus-visible:ring-2 focus-visible:ring-ash"
    >
      {props.children}
    </button>
  )
}

/**
 * A live check on something outside the studio (a Claude session, the
 * extension): waiting in fog on paper-tint until Stepradar sees it, then
 * green. A polite live region, so the change is said.
 */
export function LiveCheck(props: { connected: boolean; waiting: React.ReactNode; done: React.ReactNode }) {
  return (
    <p
      aria-live="polite"
      className={cn('flex items-center gap-2.5 rounded-[10px] border px-3.5 py-3 text-sm', {
        'border-field-green/35 bg-field-green-soft': props.connected,
        'border-mist bg-paper-tint text-graphite': !props.connected,
      })}
    >
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-full', { 'bg-field-green': props.connected, 'bg-smoke': !props.connected })}
      />
      <span>{props.connected ? props.done : props.waiting}</span>
    </p>
  )
}

/** How long a live check waits before it offers what to check: the extension asks every minute, a listening session sooner. */
export const WAITED_MS = 2 * 60_000

/**
 * What to check when a live check waited past WAITED_MS: a numbered list
 * under a fold, open, since by then the operator likely looks for it.
 */
export function StillWaiting(props: { children: React.ReactNode }) {
  return (
    <Collapsible summary="Still waiting? Check these" defaultOpen>
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-graphite marker:text-ash">{props.children}</ol>
    </Collapsible>
  )
}

/** The command that has a backend read real platforms (ADR 0002), from the folder Stepradar is in. */
const REAL_MODE_COMMAND = 'pnpm --filter @stepradar/convex exec convex env set PROVIDERS_MODE real'

/**
 * Says so when the backend reads mock data (ADR 0002): the threads, drafts
 * and session the setup shows are then made up, which an operator who ran
 * the demo's `pnpm backend:up` would not otherwise know.
 */
export function MockModeNote() {
  return (
    <Alert tone="warning" title="This backend reads mock data" className="mb-4">
      <div className="space-y-2">
        <p>
          The threads, drafts and Claude Code session in this setup are made up: the demo’s backend (pnpm backend:up) starts that way. To
          read real platforms, run this in a terminal in the folder Stepradar is in, then open this page again:
        </p>
        <CopyCommand command={REAL_MODE_COMMAND} />
      </div>
    </Alert>
  )
}

/** The way back to the inbox, for Add account, which leaves the inbox for a few steps. */
export function BackToInbox() {
  return (
    <Link to="/" className="underline decoration-fog underline-offset-2 hover:text-ink hover:decoration-ink">
      Back to the inbox
    </Link>
  )
}
