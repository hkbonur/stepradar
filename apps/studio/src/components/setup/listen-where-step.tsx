import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { LISTENS_IN_MAX, handleOf, isFeedPlatform, placeLabel, placeOf } from '@stepradar/shared'
import { useQuery } from 'convex/react'
import { AccountSearches } from '@/components/account-searches'
import { Button, Skeleton } from '@/components/ui'
import { CommunityList, SubredditsForm } from '@/components/where-it-listens'
import { StepCard } from './setup-frame'

/**
 * Step 5, where the account listens: on Reddit the subreddits, with the
 * account page's form ("Saved 2 subreddits") and each subreddit's rules as
 * read; on Reddit, X and LinkedIn what the site's search asks for, the
 * account page's section, where Claude proposes searches for the site; on a
 * forum what the listener reads there, with nothing to fill in.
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
  const place = placeOf(account)
  const reddit = place.platform === 'reddit'
  const listensIn = account.listensIn ?? []
  return (
    <StepCard
      title="Where to listen"
      lead={
        reddit
          ? `The subreddits ${handleOf(account)} reads, ${LISTENS_IN_MAX} at most. Stepradar reads each one’s rules before it drafts there.`
          : isFeedPlatform(account.platform)
            ? `Stepradar’s extension searches ${placeLabel(place)} every hour, in your Chrome, for what people write about ${props.sponsorName}, its competitors and its search terms. Propose searches has Claude write some in ${placeLabel(place)}’s own search words; you can change them later on the account’s page.`
            : `The listener reads ${placeLabel(place)} every hour: its new topics, and what people write about ${props.sponsorName}, its competitors and its search terms. There is nothing to fill in.`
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
      {place.platform !== 'forum' && (
        <div className="mt-1 border-t border-mist pt-3">
          <AccountSearches account={account} site={place.platform} asked={data.asked} />
        </div>
      )}
    </StepCard>
  )
}
