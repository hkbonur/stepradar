/**
 * An account's rules and facts (CONTEXT.md, "Memory"): the one list the
 * operator writes on the account's page and the writer reads before every
 * reply and every message to a switcher. No entry is ever deleted: one the
 * operator retires stays, so the page can show what the account once kept
 * to.
 */

/** A rule the account keeps to ("never name a price"), or a fact it knows ("the free plan has 100 submissions"). */
export const MEMORY_KINDS = ['fact', 'rule'] as const
export type MemoryKind = (typeof MEMORY_KINDS)[number]

/** Active entries are read. A retired one the operator took back: it is not read again, and it stays. */
export const MEMORY_STATUSES = ['active', 'retired'] as const
export type MemoryStatus = (typeof MEMORY_STATUSES)[number]

/** An operator's entry stays one short sentence or two, so the writer's prompt stays short. */
export const MEMORY_TEXT_MAX = 280

/** Why the operator's text cannot be stored as it is, or null when it can. */
export function memoryTextProblem(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return 'Say what to remember.'
  if (trimmed.length > MEMORY_TEXT_MAX) return `Keep it to ${MEMORY_TEXT_MAX} characters; this is ${trimmed.length}.`
  return null
}

/** How an operator's entry is stored: trimmed, opening with a capital, ending with an end mark. */
export function memorySentence(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
  return /[.!?…"'”’)]$/.test(capital) ? capital : `${capital}.`
}

/** Whether two entries say the same thing, so the same fact is not stored twice. */
export function sameMemoryText(a: string, b: string): boolean {
  const normal = (text: string) =>
    text
      .trim()
      .toLowerCase()
      .replace(/[.!?…]+$/, '')
      .replace(/\s+/g, ' ')
  return normal(a) === normal(b)
}
