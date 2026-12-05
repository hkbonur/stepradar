import type { Platform } from '@stepradar/shared'

/**
 * The setup's steps (CONTEXT.md, Setup), in order, and which one the
 * operator is on, worked out from what Stepradar sees rather than stored, so
 * a setup left halfway resumes where it stopped. Only what the operator
 * chose to skip is kept, in the browser (`readSkipped`).
 */
// Claude Code comes first, so the product step can ask it to propose the competitors and search terms.
export const SETUP_STEPS = ['session', 'product', 'extension', 'account', 'listensWhere', 'firstListen'] as const
export type SetupStep = (typeof SETUP_STEPS)[number]

/**
 * The steps the sidebar's Add account runs: one more account, the extension
 * for a Reddit, X or LinkedIn account while it was never seen (`stepAfter`), where it
 * listens, its first listen.
 */
export const ADD_ACCOUNT_STEPS = ['account', 'extension', 'listensWhere', 'firstListen'] as const satisfies readonly SetupStep[]

/** A step the operator can leave for later: Claude Code ("Skip for now") and the extension ("I only use forums"). */
export type Skippable = 'session' | 'extension'

/** What the steps are checked against: the setup query's answer, in the few facts a step needs. */
export interface SetupFacts {
  product: boolean
  sessionSeen: boolean
  extensionSeen: boolean
  /** The account the last steps are about: the first run's, or the one Add account created. */
  account: { platform: Platform; listensIn: number; listened: boolean } | null
}

/** Where a step stands: done (Stepradar sees it taken), skipped by the operator, or still to do. */
export type StepState = 'done' | 'skipped' | 'todo'

export function stepState(step: SetupStep, facts: SetupFacts, skipped: readonly Skippable[]): StepState {
  switch (step) {
    case 'product':
      return facts.product ? 'done' : 'todo'
    case 'session':
      if (facts.sessionSeen) return 'done'
      return skipped.includes('session') ? 'skipped' : 'todo'
    case 'extension':
      if (facts.extensionSeen) return 'done'
      if (skipped.includes('extension')) return 'skipped'
      // The extension reads Reddit, X and LinkedIn: a forum account needs none.
      return facts.account?.platform === 'forum' ? 'skipped' : 'todo'
    case 'account':
      return facts.account === null ? 'todo' : 'done'
    case 'listensWhere':
      if (facts.account === null) return 'todo'
      // Only a Reddit account names where it listens: a forum account listens on its forum, and one on X or LinkedIn
      // searches the whole site, with nothing to fill in.
      return facts.account.platform !== 'reddit' || facts.account.listensIn > 0 ? 'done' : 'todo'
    case 'firstListen':
      return facts.account?.listened === true ? 'done' : 'todo'
  }
}

/** The step to open: the first of `steps` still to do, or the last once every one is done or skipped. */
export function currentStep(steps: readonly SetupStep[], facts: SetupFacts, skipped: readonly Skippable[]): SetupStep {
  const open = steps.find((step) => stepState(step, facts, skipped) === 'todo')
  const last = steps.at(-1)
  if (last === undefined) throw new Error('the setup has no steps')
  return open ?? last
}

/**
 * Whether Continue and Back pass over a step: the extension, where it comes
 * after the account (Add account), is for that account's sake only, so it is
 * passed over once it needs nothing: connected already, or the account is on
 * a forum.
 */
function passedOver(steps: readonly SetupStep[], candidate: SetupStep, facts: SetupFacts, skipped: readonly Skippable[]): boolean {
  if (candidate !== 'extension' || steps.indexOf('extension') < steps.indexOf('account')) return false
  return stepState(candidate, facts, skipped) !== 'todo'
}

/** The step Continue opens after `step`: the next of `steps` not passed over. `facts` already name an account just created. */
export function stepAfter(steps: readonly SetupStep[], step: SetupStep, facts: SetupFacts, skipped: readonly Skippable[]): SetupStep {
  const next = steps.slice(steps.indexOf(step) + 1).find((candidate) => !passedOver(steps, candidate, facts, skipped))
  return next ?? step
}

/** The step Back opens from `step`: the one before it not passed over; none from the first. */
export function stepBefore(
  steps: readonly SetupStep[],
  step: SetupStep,
  facts: SetupFacts,
  skipped: readonly Skippable[]
): SetupStep | undefined {
  return steps
    .slice(0, steps.indexOf(step))
    .reverse()
    .find((candidate) => !passedOver(steps, candidate, facts, skipped))
}

const SKIPPED_KEY = 'setup-skipped'

/** What the operator skipped, kept in this browser; nothing when the browser keeps nothing (private mode). */
export function readSkipped(): Skippable[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(SKIPPED_KEY) ?? '[]')
    if (!Array.isArray(kept)) return []
    return kept.filter((entry): entry is Skippable => entry === 'session' || entry === 'extension')
  } catch {
    return []
  }
}

export function writeSkipped(skipped: readonly Skippable[]): void {
  try {
    localStorage.setItem(SKIPPED_KEY, JSON.stringify(skipped))
  } catch {
    // Private mode: the skip lives for this tab only.
  }
}
