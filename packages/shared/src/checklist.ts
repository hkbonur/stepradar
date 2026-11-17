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

/**
 * How much an item holds back, by what it asks: a missing key stops a whole
 * path of the listener (the web search, Reddit's reader), a connection stops
 * one account's reading, a page to visit by hand stops nothing. Lower comes
 * first, then the oldest.
 */
const CHECKLIST_RANK = { set_provider_key: 0, connect_account: 1, visit: 2, learn_voice: 3 } as const

/** An item done by hand on a platform, with no action, ranks with a page to visit. */
const BY_HAND_RANK = CHECKLIST_RANK.visit

/** The order the checklist, an account's Waits on you and Today's alert list open items in: what holds back most first, then the oldest. */
export function byChecklistRank<Item extends { action?: { kind: keyof typeof CHECKLIST_RANK }; createdAt: number }>(
  a: Item,
  b: Item
): number {
  const rank = (item: Item) => (item.action === undefined ? BY_HAND_RANK : CHECKLIST_RANK[item.action.kind])
  return rank(a) - rank(b) || a.createdAt - b.createdAt
}
