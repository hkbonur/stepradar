import { api } from '@stepradar/convex/_generated/api'
import { createFileRoute } from '@tanstack/react-router'
import React from 'react'
import { ProspectCard, ProspectHeading, type Prospect } from '@/components/prospect-card'
import { SegmentsSection, type Segment } from '@/components/prospect-segments'
import { Collapsible, Count, Empty, PageHeader, Skeleton } from '@/components/ui'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

export const Route = createFileRoute('/prospects')({ component: ProspectsPage })

/** The clock steps every half minute: a pass waits on the extension, then reads for a few minutes. */
const CLOCK_MS = 30_000

/**
 * Prospects (ADR 0020): organizations whose own site shows the work that
 * brings the problem the product solves. The segments with Find prospects,
 * then a card per organization under its status, with who to write to and
 * the one email the writer drafts when asked.
 */
function ProspectsPage() {
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.prospects.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  return (
    <div className="max-w-[52rem]">
      <PageHeader title="Prospects" />
      <p className="mb-8 max-w-[62ch] text-[13px] text-graphite">
        Organizations whose work brings the problem your product solves, found on their own sites. You write to each one once, from your own
        mailbox, to the person or address their site publishes.
      </p>
      {view === undefined ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="flex flex-col gap-10">
          <ProspectSections prospects={view.prospects} segments={view.segments} nextMessageAt={view.nextMessageAt} />
          <SegmentsSection view={view} />
        </div>
      )}
    </div>
  )
}

const SECTIONS = [
  { kind: 'new', title: 'To write to' },
  { kind: 'contacted', title: 'Written to' },
] as const

function ProspectSections(props: { prospects: Prospect[]; segments: Segment[]; nextMessageAt: number | null }) {
  const { prospects } = props
  if (prospects.length === 0)
    return <Empty>No prospects yet. Find prospects on a segment searches Google for its organizations and reads their sites.</Empty>
  const closed = prospects.filter((prospect) => prospect.status.kind === 'let_go' || prospect.status.kind === 'said_no')
  return (
    <>
      {SECTIONS.map((section) => (
        <ProspectSection
          key={section.kind}
          title={section.title}
          prospects={prospects.filter((prospect) => prospect.status.kind === section.kind)}
          segments={props.segments}
          nextMessageAt={props.nextMessageAt}
        />
      ))}
      {closed.length > 0 && (
        <Collapsible summary="Let go and said no" count={closed.length}>
          <ProspectList prospects={closed} segments={props.segments} nextMessageAt={props.nextMessageAt} />
        </Collapsible>
      )}
    </>
  )
}

function ProspectSection(props: { title: string; prospects: Prospect[]; segments: Segment[]; nextMessageAt: number | null }) {
  const id = React.useId()
  if (props.prospects.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="flex items-center gap-2 text-title">
        {props.title}
        <Count value={props.prospects.length} />
      </h2>
      <ProspectList prospects={props.prospects} segments={props.segments} nextMessageAt={props.nextMessageAt} />
    </section>
  )
}

function ProspectList(props: { prospects: Prospect[]; segments: Segment[]; nextMessageAt: number | null }) {
  return (
    <ul className="flex flex-col gap-3">
      {props.prospects.map((prospect) => {
        const segment = props.segments.find((one) => one._id === prospect.segmentId) ?? null
        return (
          <li key={prospect._id}>
            <ProspectCard prospect={prospect} segment={segment} nextMessageAt={props.nextMessageAt} actions={null}>
              <ProspectHeading prospect={prospect} segment={segment} />
            </ProspectCard>
          </li>
        )
      })}
    </ul>
  )
}
