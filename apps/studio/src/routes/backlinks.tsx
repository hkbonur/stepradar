import { api } from '@stepradar/convex/_generated/api'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { AffiliateProgramCard } from '@/components/affiliate-program'
import { BacklinksBoard } from '@/components/backlink-list'
import { BacklinkSearchesCard } from '@/components/backlink-searches'
import { Collapsible, PageHeader, Skeleton } from '@/components/ui'

export const Route = createFileRoute('/backlinks')({ component: BacklinksPage })

/**
 * Backlinks (ADR 0014; DESIGN.md, Backlinks): pages on other sites whose
 * readers may need the sponsor. The backlinks a pass kept, a card per
 * site under its status, then, folded, the workspace's backlink searches and
 * its affiliate program, which the passes and the messages read.
 */
function BacklinksPage() {
  const workspace = useQuery(api.private.workspace.get, {})
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  return (
    <div className="max-w-[52rem]">
      <PageHeader title="Backlinks" />
      {workspace === undefined ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="flex flex-col gap-10">
          <BacklinksBoard sponsorName={workspace.sponsorName} />
          {/* What the passes and the messages read, folded like an account's How it writes; open while no search is saved. */}
          <Collapsible
            summary="How it finds and writes"
            meta="Backlink searches and the affiliate program"
            defaultOpen={(workspace.backlinkSearches ?? []).length === 0}
          >
            <div className="flex flex-col gap-6 pt-3">
              <BacklinkSearchesCard saved={workspace.backlinkSearches ?? []} />
              <AffiliateProgramCard saved={workspace.affiliateProgram} sponsorUrl={workspace.sponsorUrl} />
            </div>
          </Collapsible>
        </div>
      )}
    </div>
  )
}
