import { ProspectDetail } from './prospect-card'
import type { ItemActions, Open } from './open-item-parts'

/**
 * The open item's prospect (components/open-item.tsx, ADR 0020, decision
 * 9): an organization that may need the product, as the Prospects page
 * opens it. Marking it written to takes it off the list; Let go waits a few
 * seconds for Undo.
 */
export function OpenProspect(props: { open: Extract<Open, { kind: 'prospect' }>; titleId: string; actions: ItemActions }) {
  const { prospect, segment, nextMessageAt } = props.open
  return (
    <ProspectDetail prospect={prospect} segment={segment} nextMessageAt={nextMessageAt} actions={props.actions} titleId={props.titleId} />
  )
}
