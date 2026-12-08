import { api } from '@stepradar/convex/_generated/api'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { z } from 'zod'
import { AiAnswersTab, AiQuestionsCard, AskButton } from '@/components/ai-answers'
import { shownTabs } from '@/components/list-detail'
import { Count, PageHeader, PagePane, Skeleton, tabClass } from '@/components/ui'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/** The clock steps every half minute: a pass waits on the extension for a minute or two. */
const CLOCK_MS = 30_000

const TABS = [
  { tab: 'answers', label: 'Answers' },
  { tab: 'questions', label: 'Questions' },
] as const

/** The tab and the open AI question, in the address, so a reload or a link keeps them. */
const searchSchema = z.object({ tab: z.enum(TABS.map((entry) => entry.tab)).optional(), id: z.string().optional() })

export const Route = createFileRoute('/ai-answers')({ component: AiAnswersPage, validateSearch: searchSchema })

/**
 * AI answers (ADR 0015; DESIGN.md, AI answers): what Google's AI Overview
 * tells the sponsor's customers. The AI questions are a list beside the one
 * open, with its newest AI answer; Ask now is in the bar, and the AI
 * questions the passes ask are edited on a tab of their own, where the page
 * starts while none is saved.
 */
function AiAnswersPage() {
  const search = Route.useSearch()
  const workspace = useQuery(api.private.workspace.get, {})
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.aiAnswers.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  const tab = search.tab ?? (view !== undefined && view.questions.length === 0 ? 'questions' : 'answers')
  const itemOpen = tab === 'answers' && view !== undefined && view.questions.some((asked) => asked.question === search.id)
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <PageHeader
        title="AI answers"
        itemOpen={itemOpen}
        tabs={shownTabs(TABS, tab, (entry) => (entry.tab === 'questions' ? null : (view?.questions.length ?? 0))).map((entry) => (
          <Link
            key={entry.tab}
            to="/ai-answers"
            search={{ tab: entry.tab }}
            aria-current={entry.current ? 'true' : undefined}
            className={tabClass(entry.current)}
          >
            {entry.label}
            {entry.count !== null && <Count value={entry.count} />}
          </Link>
        ))}
      >
        {view !== undefined && <AskButton view={view} />}
      </PageHeader>
      {view === undefined || workspace === undefined ? (
        <div className="p-6">
          <Skeleton className="h-40" />
        </div>
      ) : tab === 'questions' ? (
        <PagePane>
          <AiQuestionsCard saved={workspace.aiQuestions ?? []} />
        </PagePane>
      ) : (
        <AiAnswersTab view={view} id={search.id} />
      )}
    </div>
  )
}
