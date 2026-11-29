import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { LISTENS_IN_MAX, handleOf, isFeedPlatform, placeLabel, placeOf } from '@stepradar/shared'
import { useQuery } from 'convex/react'
import { Button, Skeleton } from '@/components/ui'
import { CommunityList, SubredditsForm } from '@/components/where-it-listens'
import { StepCard } from './setup-frame'

/**
 * Step 5, where the account listens: on Reddit the subreddits, with the
 * account page's form ("Saved 2 subreddits") and each subreddit's rules as
 * read; on a forum what the listener reads there, and on X or LinkedIn what
 * the extension searches for, with nothing to fill in.
 */
export function ListenWhereStep(props: { accountId: Id<'accounts'>; sponsorName: string; onBack?: () => void; onDone: () => void }) {
  const data = useQuery(api.private.accounts.get, { accountId: props.accountId })
  if (data === undefined || data === null) {
    return (
      <StepCard title="Where to listen" lead="" onBack={props.onBack} actions={null}>
        <Skeleton className="h-32" />
      </StepCard>
    )
  }
  const { account } = data
  const reddit = account.platform === 'reddit'
  const listensIn = account.listensIn ?? []
  return (
    <StepCard
      title="Where to listen"
      lead={
        reddit
          ? `The subreddits ${handleOf(account)} reads, ${LISTENS_IN_MAX} at most. Stepradar reads each one’s rules before it drafts there.`
          : isFeedPlatform(account.platform)
            ? `Stepradar’s extension searches ${placeLabel(placeOf(account))} every hour, in your Chrome, for what people write about ${props.sponsorName}, its competitors and its search terms. There is nothing to fill in.`
            : `The listener reads ${placeLabel(placeOf(account))} every hour: its new topics, and what people write about ${props.sponsorName}, its competitors and its search terms. There is nothing to fill in.`
      }
      onBack={props.onBack}
      actions={
        <Button variant="primary" disabled={reddit && listensIn.length === 0} onClick={props.onDone}>
          Continue
        </Button>
      }
    >
      {reddit && <SubredditsForm accountId={account._id} saved={listensIn} />}
      <CommunityList account={account} communities={data.communities} />
    </StepCard>
  )
}
