/**
 * Where keyboard focus goes once a card leaves its list: the card after it,
 * else the one before it, so the operator keeps their place instead of
 * landing at the top of the page; the page's status line when no card is
 * left; nowhere when focus was not inside the card, so a card that leaves
 * while the operator types elsewhere takes nothing from them.
 *
 * Read it before the request: by the time a request resolves, the backend's
 * answer may already have taken the card off the page, and the focus with it.
 */
export type FocusAfter = { kind: 'stay' } | { kind: 'card'; card: HTMLElement } | { kind: 'status' }

export function focusAfterLeaving(card: HTMLElement | null): FocusAfter {
  if (card === null || !card.contains(document.activeElement)) return { kind: 'stay' }
  const next = siblingCard(card, 'nextElementSibling') ?? siblingCard(card, 'previousElementSibling')
  return next === null ? { kind: 'status' } : { kind: 'card', card: next }
}

/** Moves focus as `focusAfterLeaving` said; true when the page's status line should take it. */
export function handOffFocus(after: FocusAfter): boolean {
  if (after.kind === 'card') after.card.focus()
  return after.kind === 'status'
}

function siblingCard(card: HTMLElement, direction: 'nextElementSibling' | 'previousElementSibling'): HTMLElement | null {
  let sibling = card[direction]
  while (sibling !== null) {
    if (sibling instanceof HTMLElement && sibling.tagName === 'ARTICLE') return sibling
    sibling = sibling[direction]
  }
  return null
}
