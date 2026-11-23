export const CHECKLIST_STATUSES = ['open', 'done'] as const
export type ChecklistStatus = (typeof CHECKLIST_STATUSES)[number]

/**
 * How much an item holds back, by what it asks: a page to visit by hand
 * comes before learning a voice. Lower comes first, then the oldest.
 */
const CHECKLIST_RANK = { visit: 0, learn_voice: 1 } as const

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
