import { createFileRoute } from '@tanstack/react-router'
import { ActivityFeed } from '@/components/activity-feed'
import { usePageTitle } from '@/lib/use-page-title'

export const Route = createFileRoute('/activity')({ component: ActivityPage })

/**
 * Activity on a page of its own (DESIGN.md, Activity): the feed the inbox
 * shows beside it, for a screen too narrow for four columns and for reading
 * the whole day at once.
 */
function ActivityPage() {
  usePageTitle('Activity')
  return (
    <div className="flex max-w-[44rem] flex-col">
      <ActivityFeed layout="page" accountId={null} />
    </div>
  )
}
