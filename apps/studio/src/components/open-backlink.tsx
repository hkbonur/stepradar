import { BacklinkDetail } from './backlink-list'
import type { ItemActions, Open } from './open-item-parts'

/**
 * The open item's backlink (components/open-item.tsx, ADR 0014, decision
 * 7): a page on someone else's site whose readers may need the sponsor,
 * as the Backlinks page opens it. Marking it contacted takes it off the
 * list; Let go waits a few seconds for Undo.
 */
export function OpenBacklink(props: { open: Extract<Open, { kind: 'backlink' }>; titleId: string; actions: ItemActions }) {
  const { backlink, sponsorName, nextMessageAt } = props.open
  return (
    <BacklinkDetail
      backlink={backlink}
      sponsorName={sponsorName}
      nextMessageAt={nextMessageAt}
      titleId={props.titleId}
      actions={props.actions}
    />
  )
}
