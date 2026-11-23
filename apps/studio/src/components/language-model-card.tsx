import { api } from '@stepradar/convex/_generated/api'
import { LANGUAGE_MODELS, LANGUAGE_MODEL_LABELS, type LanguageModel } from '@stepradar/shared'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { Card, ErrorLine, Mono, Skeleton } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

const HINTS: Record<LanguageModel, string> = {
  anthropic: 'Billed per token on your Anthropic key, set under Your keys.',
  session: 'On your Claude subscription: Claude Code with Stepradar’s plugin answers while it runs /stepradar:listen.',
}

/**
 * What answers the agents in real mode (ADR 0009, decision 2): the Anthropic
 * key or the operator's Claude session. With the session, it says whether
 * asks wait and when the session last answered, so a step that waits says why.
 */
export function LanguageModelCard() {
  const status = useQuery(api.private.model.status, {})
  const choose = useMutation(api.private.model.choose)
  const [error, setError] = React.useState<string | null>(null)
  if (status === undefined) return <Skeleton className="h-32" />
  const pick = (model: LanguageModel) => {
    setError(null)
    choose({ model }).catch((caught: unknown) => setError(errorMessage(caught)))
  }
  const stuck = status.model === 'session' && status.waiting > 0
  return (
    <Card title="Language model" description="What the classifier, the writer, the judge and the analyst ask, in real mode.">
      <fieldset className="space-y-2 text-sm">
        <legend className="sr-only">Language model</legend>
        {LANGUAGE_MODELS.map((model) => (
          <label key={model} className="flex items-start gap-2">
            <input type="radio" name="language-model" className="mt-1" checked={status.model === model} onChange={() => pick(model)} />
            <span>
              <span className="font-medium">{LANGUAGE_MODEL_LABELS[model]}</span>
              <span className="block text-xs text-ash">{HINTS[model]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {status.model === 'session' && (
        <p className={stuck ? 'mt-3 text-xs text-alert-amber-deep' : 'mt-3 text-xs text-ash'}>
          {status.waiting > 0 ? `${status.waiting} waiting for your session` : 'Nothing waits'}
          {' · '}
          {status.lastAnsweredAt === null ? 'never answered yet' : `last answered ${relativeTime(status.lastAnsweredAt)}`}
          {stuck && (
            <>
              : run <Mono>/stepradar:listen</Mono> in Claude Code.
            </>
          )}
        </p>
      )}
      {error !== null && <ErrorLine>{error}</ErrorLine>}
    </Card>
  )
}
