import { createFileRoute } from '@tanstack/react-router'
import { ActivityFeed, ActivityState } from '@/components/activity-feed'
import { PageBody, PageHeader } from '@/components/ui'

export const Route = createFileRoute('/activity')({ component: ActivityPage })

/**
 * Activity on a page of its own (DESIGN.md, Activity): what the agents run
 * now, what runs next and what ran today, with the state in its bar. The
 * sidebar's status line and its Activity entry lead here.
 */
function ActivityPage() {
  return (
    <>
      <PageHeader title="Activity">
        <ActivityState />
      </PageHeader>
      <PageBody>
        <ActivityFeed accountId={null} />
      </PageBody>
    </>
  )
}
