import { PLATFORM_HANDLES, PLATFORM_KIND_LABELS, placeLabel, samePlace, type PlatformPlace } from './platforms'
import { namesSponsor, sameHandle } from './replies'

/**
 * The setup's account step: the flow that adds the operator's own accounts, one step per
 * account, on the first run and one at a time later. The operator names the
 * account (its platform and its handle there); the writer proposes its niche,
 * its tone and its affiliation line from the product, and the operator edits
 * the proposal in place before it is created.
 */

/** How many accounts the first run adds at most; more are added one at a time. */
export const SETUP_ACCOUNTS_MAX = 5

/**
 * Which of the operator's accounts it is: what the operator gives before the
 * writer proposes. Its place is its platform, and on a forum the forum the
 * setup found at the address the operator gave.
 */
export type AccountIdentity = PlatformPlace & {
  /** The account's handle on its platform, as the platform spells it (shared `PLATFORM_HANDLES`). */
  handle: string
}

/** An account as its handle is compared: where it takes part, and its handle there. */
type PlacedHandle = PlatformPlace & { handle: string }

/** What the writer proposes for a new account, and what the operator edits before creating it. */
export interface AccountProposal {
  /** What the account talks about and who it talks to (CONTEXT.md, "Niche"). */
  niche: string
  /** Who the account is and how it speaks (CONTEXT.md, "Tone"). */
  tone: string
  /** How the account says it builds the sponsor, said as written in every draft that names it (CONTEXT.md, "Affiliation line"). */
  affiliationLine: string
}

/** What stops the writer proposing for the account the operator names: its identity's problems, and a handle another account has where it takes part. */
export function namedAccountProblems(identity: AccountIdentity, accounts: readonly PlacedHandle[]): string[] {
  const taken = takenHandleProblem(identity, accounts)
  return [...identityProblems(identity), ...(taken === null ? [] : [taken])]
}

/**
 * Why an account's handle is taken: another account has it in the same
 * place, in any case; null when none has. The same handle on two platforms,
 * or on two forums, is two accounts.
 */
export function takenHandleProblem(identity: PlacedHandle, accounts: readonly PlacedHandle[]): string | null {
  const taken = accounts.some((account) => samePlace(account, identity) && sameHandle(account.handle, identity.handle))
  return taken ? `The ${placeLabel(identity)} handle ${identity.handle} is taken.` : null
}

/**
 * Everything wrong with the account the operator names, in their words;
 * none when the writer can propose for it. Whether its handle is taken is
 * `takenHandleProblem`'s, which reads the roster; `namedAccountProblems`
 * asks both.
 */
export function identityProblems(identity: AccountIdentity): string[] {
  const problems: string[] = []
  const handles = PLATFORM_HANDLES[identity.platform]
  if (!handles.pattern.test(identity.handle)) problems.push(`${PLATFORM_KIND_LABELS[identity.platform]} handles are ${handles.rule}.`)
  return problems
}

/** The fields of an account's profile written in words, each saved on its own on the account's page. */
export const PROFILE_TEXT_FIELDS = ['niche', 'tone', 'affiliationLine'] as const
export type ProfileTextField = (typeof PROFILE_TEXT_FIELDS)[number]

/** What is wrong with one written field of the profile as the operator typed it; null when it can be saved. */
export function profileFieldProblem(field: ProfileTextField, text: string, sponsorName: string): string | null {
  switch (field) {
    case 'niche':
      return text.trim().length === 0 ? 'Say what the account talks about and who it talks to: its niche.' : null
    case 'tone':
      return text.trim().length === 0 ? 'Say who the account is and how it speaks: its tone.' : null
    case 'affiliationLine':
      return affiliationProblems(text, sponsorName)[0] ?? null
  }
}

/** Everything wrong with the proposal as the operator edited it; none when the account can be created. */
export function proposalProblems(proposal: AccountProposal, sponsorName: string): string[] {
  return PROFILE_TEXT_FIELDS.flatMap((field) => profileFieldProblem(field, proposal[field], sponsorName) ?? [])
}

/** What is wrong with an affiliation line: it must say, in a sentence that names it, that the operator builds the sponsor. */
export function affiliationProblems(line: string, sponsorName: string): string[] {
  return namesSponsor(line.trim(), sponsorName) ? [] : [`The affiliation line says that you build ${sponsorName}, and names it.`]
}
