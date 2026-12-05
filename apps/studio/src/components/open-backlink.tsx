import { BacklinkReading, backlinkFacts } from './backlink-parts'
import { BacklinkStanding } from './backlink-standing'
import { MetaLine, OpenTitle, type ItemActions, type Open } from './open-item-parts'
import { relativeTime } from '@/lib/format'

/**
 * The open item's backlink (components/open-item.tsx, ADR 0014, decision
 * 7): a page on someone else's site whose readers may need the sponsor,
 * with what was measured and read of it, how to reach the site, and the
 * message the writer drafts when asked. Marking it contacted takes it off
 * the list; Let go waits a few seconds for Undo.
 */
export function OpenBacklink(props: { open: Extract<Open, { kind: 'backlink' }>; titleId: string; actions: ItemActions }) {
  const { backlink, sponsorName, voices, nextMessageAt } = props.open
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine
          parts={[...backlinkFacts(backlink), `found ${relativeTime(backlink.foundAt)}`]}
          href={backlink.url}
          site={backlink.host}
        />
        <OpenTitle id={props.titleId}>{backlink.title}</OpenTitle>
      </div>
      <BacklinkReading backlink={backlink} sponsorName={sponsorName} />
      <BacklinkStanding backlink={backlink} voices={voices} nextMessageAt={nextMessageAt} actions={props.actions} />
    </>
  )
}
