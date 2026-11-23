export const CHECKLIST_STATUSES = ['open', 'done'] as const
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number]

/** The order the checklist, an account's Waits on you and Today's alert list open items in: the oldest first. */
export function byChecklistOrder(a: { createdAt: number }, b: { createdAt: number }): number {
  return a.createdAt - b.createdAt
}
