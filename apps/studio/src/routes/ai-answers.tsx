import { api } from '@stepradar/convex/_generated/api'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { AiAnswersBoard, AiQuestionsCard } from '@/components/ai-answers'
import { PageHeader, Skeleton } from '@/components/ui'

export const Route = createFileRoute('/ai-answers')({ component: AiAnswersPage })

/**
 * AI answers (ADR 0015): what Google's AI Overview tells the sponsor's
 * customers, each AI question with its newest AI answer, then the AI
 * questions the passes ask.
 */
function AiAnswersPage() {
  const workspace = useQuery(api.private.workspace.get, {})
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  return (
    <div className="max-w-[52rem]">
      <PageHeader title="AI answers" />
      {workspace === undefined ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="flex flex-col gap-10">
          <AiAnswersBoard />
          <AiQuestionsCard saved={workspace.aiQuestions ?? []} />
        </div>
      )}
    </div>
  )
}
