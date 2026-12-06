import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import {
  LISTENS_IN_MAX,
  LISTEN_COUNTS_DAYS,
  communityLabel,
  keptNothing,
  placeOf,
  sameCommunity,
  type SelfPromotion,
} from '@stepradar/shared'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { BackLink, ListDetail, RowLines, listRowProps, type OpenRow } from './list-detail'
import { OpenTitle, Said } from './open-item-parts'
import type { Queued } from './queued-action'
import { Button, ClampedText, Empty, FIELD_LABEL, PagePane, StatusLine, type StatusTone } from './ui'
import { MENTION_WORDS, SubredditsForm, countInWords, listeningWords, listensIn, type Communities } from './where-it-listens'
import { cn } from '@/lib/cn'
import { relativeTime } from '@/lib/format'

/**
 * An account's communities (DESIGN.md, Account page): the subreddits a
 * Reddit account listens in, or the categories a forum's listener met, as a
 * list beside the one open (DESIGN.md, List and detail). A community, open,
 * says what its rules say of naming the product and why, the rules as read,
 * and what the listener read and kept there; on Reddit, Remove. On Reddit
 * the list ends with Edit subreddits, which opens the field the operator
 * names them in and the subreddits search found someone in, each with Add.
 */

type Community = Communities[number]

/** The subreddits search found someone in that the account does not listen in (core/communities.ts `subredditsToOffer`). */
type Offered = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>['offered']

/** What is open beside the list: a community, or on Reddit the subreddits' form. */
type Open = { kind: 'community'; community: Community } | { kind: 'edit' }

/**
 * What the address opens (`?community=`, `?edit=`): the community it names,
 * whatever its case; on Reddit the subreddits' form, for `edit` and for a
 * subreddit the account does not listen in, which the form offers to add;
 * nothing for a category the forum's listener has not met.
 */
export function communityChosen(
  account: Doc<'accounts'>,
  communities: Communities,
  search: { community?: string; edit?: boolean }
): Open | undefined {
  const reddit = account.platform === 'reddit'
  if (search.edit === true && reddit) return { kind: 'edit' }
  const { community: name } = search
  if (name === undefined) return undefined
  const community = communities.find((one) => sameCommunity(one.name, name))
  if (community !== undefined) return { kind: 'community', community }
  return reddit ? { kind: 'edit' } : undefined
}

/** A row's id in the list, which the address never carries: a community's name may be any word. */
function rowId(open: Open): string {
  return open.kind === 'edit' ? 'edit' : `community:${open.community.name}`
}

/** The dot beside what a community's rules say: green where the product can be named, amber where it cannot, fog where they do not say. */
const TONES: Record<SelfPromotion, StatusTone> = { allowed: 'ok', forbidden: 'waits', unknown: 'off' }

function rowMeta(community: Community): string {
  const rules = community.rules.kind === 'read' ? MENTION_WORDS[community.rules.selfPromotion] : 'Rules not checked yet'
  const { read, kept } = community.heard
  return `${rules} · ${read === 0 ? 'nothing read' : `read ${read}, found ${kept}`}`
}

export function CommunitiesTab(props: {
  account: Doc<'accounts'>
  communities: Communities
  offered: Offered
  chosen: Open | undefined
  queued: Queued
}) {
  const { account, communities, chosen } = props
  const place = placeOf(account)
  const reddit = place.platform === 'reddit'
  const [first] = communities
  // What opens by itself: the first community, else on Reddit the form that names them.
  const open: Open | undefined =
    chosen ?? (first !== undefined ? { kind: 'community', community: first } : reddit ? { kind: 'edit' } : undefined)
  if (open === undefined) {
    return (
      <PagePane>
        <Empty>No category yet. Stepradar lists each one it meets, with what its rules say.</Empty>
      </PagePane>
    )
  }
  const row: OpenRow = { id: rowId(open), chosen: chosen !== undefined }
  const titleId = `${row.id}-title`
  const to = { to: '/accounts/$accountId', params: { accountId: account._id } } as const
  const saved = listensIn(account)
  return (
    <ListDetail
      label={reddit ? 'Subreddits' : 'Categories'}
      chosen={chosen !== undefined}
      list={
        <>
          <ul className="flex flex-col gap-px">
            {communities.map((community) => (
              <li key={community.name}>
                <Link
                  {...to}
                  search={{ tab: 'communities', community: community.name }}
                  {...listRowProps(rowId({ kind: 'community', community }), row)}
                >
                  <RowLines title={communityLabel(account.platform, community.name)} meta={rowMeta(community)} />
                </Link>
              </li>
            ))}
          </ul>
          {reddit && (
            <div className={cn({ 'mt-2 border-t border-mist pt-2': communities.length > 0 })}>
              <Link {...to} search={{ tab: 'communities', edit: true }} {...listRowProps(rowId({ kind: 'edit' }), row)}>
                <RowLines title="Edit subreddits" meta={editMeta(saved.length, props.offered.length)} />
              </Link>
            </div>
          )}
          <p className="px-3 pt-4 pb-2 text-xs text-ash">
            {listeningWords(place)} What it read and found is of the last {LISTEN_COUNTS_DAYS} days.
          </p>
        </>
      }
      detail={
        <>
          <BackLink {...to} search={{ tab: 'communities' }}>
            {reddit ? 'Every subreddit' : 'Every category'}
          </BackLink>
          {open.kind === 'community' ? (
            <CommunityDetail
              key={open.community.name}
              account={account}
              community={open.community}
              titleId={titleId}
              queued={props.queued}
            />
          ) : (
            <>
              <OpenTitle id={titleId}>Edit subreddits</OpenTitle>
              <SubredditsForm accountId={account._id} saved={saved} />
              {props.offered.length > 0 && <OfferedSubreddits account={account} offered={props.offered} queued={props.queued} />}
            </>
          )}
        </>
      }
    />
  )
}

function editMeta(saved: number, offered: number): string {
  const kept = `${saved} of ${LISTENS_IN_MAX}`
  return offered === 0 ? kept : `${kept} · found someone in ${offered} more`
}

/**
 * One community, open: what it is and when its rules were checked over its
 * name, what the rules say of naming the product with why, what the
 * listener read and kept there, the rules as read, clamped, and on Reddit
 * Remove, which takes it off the subreddits the account listens in.
 */
function CommunityDetail(props: { account: Doc<'accounts'>; community: Community; titleId: string; queued: Queued }) {
  const { account, community, queued } = props
  const { rules, heard } = community
  const setListensIn = useMutation(api.private.accounts.setListensIn)
  const navigate = useNavigate()
  const label = communityLabel(account.platform, community.name)
  const reddit = account.platform === 'reddit'
  const saved = listensIn(account)
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <p className="text-[13px] text-ash">
          {reddit ? 'Subreddit' : 'Category'} ·{' '}
          {rules.kind === 'read' ? `rules checked ${relativeTime(rules.at)}` : 'rules not checked yet'}
        </p>
        <OpenTitle id={props.titleId}>{label}</OpenTitle>
      </div>
      {rules.kind === 'unread' && (
        <p className="max-w-[65ch] text-sm leading-relaxed text-graphite">
          Stepradar reads its rules when the listener first meets it, and again every week, before anything is drafted there.
        </p>
      )}
      {rules.kind === 'read' && (
        <div className="flex flex-col gap-1.5">
          <StatusLine tone={TONES[rules.selfPromotion]}>
            <span className="font-medium">{MENTION_WORDS[rules.selfPromotion]}</span>
          </StatusLine>
          <Said who="Why:">{rules.reason}</Said>
        </div>
      )}
      <p className="text-[13px] text-graphite">
        {countInWords(heard)}.{keptNothing(heard) && ' Nobody found here.'}
      </p>
      {rules.kind === 'read' && (
        <div className="flex flex-col gap-1">
          <h3 className={FIELD_LABEL}>Its rules, as read</h3>
          {rules.text.trim() === '' ? (
            <p className="text-[13px] text-ash">It lists no rules.</p>
          ) : (
            <ClampedText
              text={rules.text}
              more="Show all its rules"
              lines={6}
              className="max-w-[65ch] text-sm leading-relaxed text-graphite"
            />
          )}
        </div>
      )}
      {saved.includes(community.name) && (
        <div className="flex">
          <Button
            size="sm"
            variant="outline"
            busy={queued.busy('remove')}
            onClick={() =>
              void queued.run(
                'remove',
                async () => {
                  await setListensIn({ accountId: account._id, communities: saved.filter((name) => name !== community.name) })
                  await navigate({ to: '/accounts/$accountId', params: { accountId: account._id }, search: { tab: 'communities' } })
                },
                `Removed ${label}: it no longer listens there.`
              )
            }
          >
            Remove<span className="sr-only"> {label}</span>
          </Button>
        </div>
      )}
    </>
  )
}

/** Where search found someone in a subreddit the account does not listen in, each with Add. */
function OfferedSubreddits(props: { account: Doc<'accounts'>; offered: Offered; queued: Queued }) {
  const { account, queued } = props
  const setListensIn = useMutation(api.private.accounts.setListensIn)
  const saved = listensIn(account)
  return (
    <section aria-label="Found elsewhere" className="border-t border-mist pt-4 text-xs">
      <h3 className={FIELD_LABEL}>Found someone where it does not listen</h3>
      <p className="mt-0.5 text-ash">Add one to read it every hour, not only when a search happens to find it.</p>
      <ul className="mt-1.5 space-y-1.5">
        {props.offered.map((entry) => {
          const label = communityLabel('reddit', entry.name)
          return (
            <li key={entry.name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-graphite">
                {label} <span className="text-ash">· {entry.found} found</span>
              </span>
              {saved.length < LISTENS_IN_MAX ? (
                <Button
                  size="sm"
                  busy={queued.busy(`add:${entry.name}`)}
                  onClick={() =>
                    void queued.run(
                      `add:${entry.name}`,
                      () => setListensIn({ accountId: account._id, communities: [...saved, entry.name] }),
                      `Added ${label}: the extension reads it every hour.`
                    )
                  }
                >
                  Add<span className="sr-only"> {label}</span>
                </Button>
              ) : (
                <span className="text-ash">It listens in {LISTENS_IN_MAX} already: remove one to add this.</span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
