import { createFileRoute } from '@tanstack/react-router'
import React from 'react'
import { ActivityFeed } from '@/components/activity-feed'

export const Route = createFileRoute('/activity')({ component: ActivityPage })

/**
 * Activity on a page of its own (DESIGN.md, Activity): the feed the inbox
 * shows beside it, for a screen too narrow for four columns and for reading
 * the whole day at once.
 */
function ActivityPage() {
  React.useEffect(() => {
    document.title = 'Activity · Stepradar'
    return () => {
      document.title = 'Stepradar'
    }
  }, [])
  return (
    <div className="flex max-w-[44rem] flex-col">
      <ActivityFeed layout="page" accountId={null} />
    </div>
  )
}
