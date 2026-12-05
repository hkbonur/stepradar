import { ProspectCard, prospectFacts } from './prospect-card'
import { MetaLine, OpenTitle, type ItemActions, type Open } from './open-item-parts'
import { relativeTime } from '@/lib/format'

/**
 * The open item's prospect (components/open-item.tsx, ADR 0020, decision
 * 9): an organization that may need the product, with who to write to and
 * the one email the writer drafts when asked. Marking it written to takes
 * it off the list; Let go waits a few seconds for Undo.
 */
export function OpenProspect(props: { open: Extract<Open, { kind: 'prospect' }>; titleId: string; actions: ItemActions }) {
  const { prospect, segment, nextMessageAt } = props.open
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine
          parts={[...prospectFacts(prospect, segment), `found ${relativeTime(prospect.foundAt)}`]}
          href={prospect.url}
          site={prospect.host}
        />
        <OpenTitle id={props.titleId}>{prospect.name}</OpenTitle>
      </div>
      <ProspectCard prospect={prospect} segment={segment} nextMessageAt={nextMessageAt} actions={props.actions}>
        {null}
      </ProspectCard>
    </>
  )
}
