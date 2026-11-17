export const CHECKLIST_STATUSES = ['open', 'done'] as const
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number]

/**
 * Whether the operator ticks the item off by hand. A connect item closes only
 * by connecting the account, so its checkbox never says it is done when it
 * is not.
 */
export function ticksOffByHand(item: { action?: { kind: string } }): boolean {
  return item.action?.kind !== 'connect_account'
}
