import {
  ACCOUNT_REACH_LABELS,
  grouped,
  pillarWeights,
  communityLabel,
  reachOf,
  shiftPillarWeights,
  shiftWeights,
  postsToMetCommunity,
  type ItemRead,
  workspaceGoal,
  type PillarScore,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { activeCommunities, communitiesOf, sameCommunity } from './communities'
import { growthOver, percentText, type GrowthLine } from './growth'
import { activeEntries, supersedeOthers } from './memory'
import { WHAT_WORKS_DAYS, measuredPostsSince, postOutcomes, rankGroups } from './report'
import { workspaceOf } from './workspace'

/**
 * The weekly strategy review. Every rule it applies is deterministic: the pure rules live in shared strategy.ts,
 * and this file reads the account's numbers for them and writes what they
 * decide, each change with a journal entry that says why.
 */

type Reader = { db: QueryCtx['db'] }
type Strategy = NonNullable<Doc<'accounts'>['strategy']>

const DAY_MS = 24 * 60 * 60 * 1000
/** Measured posts of this many days score the pillars: the report's "what works" window. */
const PILLAR_WINDOW_DAYS = WHAT_WORKS_DAYS
/** The newest journal entries the strategy page shows. */
const JOURNAL_PAGE = 200
/** What this many days brought, against the same span before it, says where an account stands against the goal. */
const STANDING_WINDOW_DAYS = 28

export interface ReviewOutcome {
  /** Changes made, one journal entry each. */
  changes: number
  /** The goal note this review left (every review leaves one). */
  goalNoteId: Id<'memories'>
}

/**
 * A change the review made, as a learning in the account's memory: what the
 * numbers showed and what the account does since. `key` names the subject; a
 * newer learning on it supersedes the older one, so the writer reads only
 * what the account believes now.
 */
async function writeLearning(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  args: { text: string; key: string; postIds: Id<'posts'>[]; now: number }
): Promise<void> {
  const learningId = await ctx.db.insert('memories', {
    accountId: account._id,
    kind: 'learning',
    text: args.text,
    actor: 'analyst',
    evidence: { postIds: [...new Set(args.postIds)], signalIds: [] },
    key: args.key,
    status: 'active',
    createdAt: args.now,
  })
  await supersedeOthers(ctx, { _id: learningId, accountId: account._id, kind: 'learning' }, (older) => older.key === args.key)
}

/** One change of the review: the journal entry is written; the phrase goes into the one chat message. */
interface Change {
  phrase: string
}

function percent(weight: number): number {
  return Math.round(weight * 100)
}

function joinAnd(parts: readonly string[]): string {
  if (parts.length <= 1) return parts.join('')
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
}

/**
 * The pillar weights step: each pillar's clicks per reach over its measured
 * posts of the last 28 days, where the account's posts carry a tracked link,
 * with reach per post to break a tie, which every platform counts, then
 * shared `shiftPillarWeights`. The scores are the report's "what works" by
 * pillar for this account alone (core/report.ts `rankGroups`), so the
 * operator reads the numbers the review acts on.
 */
async function reviewPillars(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  strategy: Strategy,
  posts: Doc<'posts'>[],
  now: number
): Promise<{ strategy: Strategy; change: Change } | null> {
  const outcomes = await postOutcomes(ctx, account.platform, measuredPostsSince(posts, now - PILLAR_WINDOW_DAYS * DAY_MS))
  const groups = rankGroups(outcomes, (post) =>
    post.pillar !== undefined && account.pillars.includes(post.pillar) ? { key: post.pillar, label: post.pillar } : null
  )
  // Where no click is counted every pillar scores none, and reach per post decides.
  const scores: (PillarScore & { postIds: Id<'posts'>[] })[] = groups.map((group) => ({
    pillar: group.key,
    score: group.clicksPerReach ?? 0,
    // One account's posts are on one platform, so reach per post is null only where none was read: nothing to break a tie with.
    tiebreak: group.reachPerPost ?? 0,
    posts: group.posts,
    postIds: group.postIds,
  }))
  const before = pillarWeights(account.pillars, strategy.pillarWeights)
  const shift = shiftPillarWeights(before, scores)
  if (!shift) return null
  const { up, down } = shift.change
  const upScore = scores.find((score) => score.pillar === up)
  const downScore = scores.find((score) => score.pillar === down)
  if (!upScore || !downScore) throw new Error(`the pillar shift moved between "${up}" and "${down}" without both scores`)
  const weightOf = (weights: readonly { pillar: string; weight: number }[], pillar: string) => {
    const entry = weights.find((candidate) => candidate.pillar === pillar)
    if (!entry) throw new Error(`pillar "${pillar}" has no weight`)
    return entry.weight
  }
  const onClicks =
    `Over the last ${PILLAR_WINDOW_DAYS} days ${percentText(upScore.score)} of the people "${up}" reached clicked through over ${upScore.posts} posts, ` +
    `and ${percentText(downScore.score)} of those "${down}" reached over ${downScore.posts}.`
  const onReach =
    `Over the last ${PILLAR_WINDOW_DAYS} days "${up}" reached ${grouped(upScore.tiebreak)} per measured post over ${upScore.posts} posts, ` +
    `and "${down}" ${grouped(downScore.tiebreak)} over ${downScore.posts}.`
  const reason = upScore.score === downScore.score ? onReach : onClicks
  await ctx.db.insert('journal', {
    accountId: account._id,
    kind: 'pillar_weights',
    actor: 'analyst',
    text:
      `"${up}" gets ${percent(weightOf(shift.weights, up))}% of the evergreen plan, up from ${percent(weightOf(before, up))}%, ` +
      `and "${down}" ${percent(weightOf(shift.weights, down))}%, down from ${percent(weightOf(before, down))}%.`,
    reason,
    evidence: {
      postIds: [...upScore.postIds, ...downScore.postIds],
      signalIds: [],
      numbers: [
        { label: `"${up}" clicks per reach (%)`, value: Math.round(upScore.score * 10_000) / 100 },
        { label: `"${down}" clicks per reach (%)`, value: Math.round(downScore.score * 10_000) / 100 },
        { label: `"${up}" reach per post`, value: Math.round(upScore.tiebreak) },
        { label: `"${down}" reach per post`, value: Math.round(downScore.tiebreak) },
        { label: `"${up}" weight (%)`, value: percent(weightOf(shift.weights, up)) },
        { label: `"${down}" weight (%)`, value: percent(weightOf(shift.weights, down)) },
      ],
    },
    createdAt: now,
  })
  await writeLearning(ctx, account, {
    text:
      `${reason} So "${up}" gets ${percent(weightOf(shift.weights, up))}% of the evergreen plan ` +
      `and "${down}" ${percent(weightOf(shift.weights, down))}%.`,
    key: 'pillars',
    postIds: [...upScore.postIds, ...downScore.postIds],
    now,
  })
  return {
    strategy: { ...strategy, pillarWeights: shift.weights },
    change: { phrase: `gave "${up}" more of the plan and "${down}" less` },
  }
}

/**
 * The community weights step, on Reddit and on a forum, where the planner
 * sends posts by community (core/planner.ts `communitiesFor`): each
 * subreddit or category the account takes part in (core/communities.ts
 * `activeCommunities`), scored by the reach per measured post of the last
 * 28 days, then shared `shiftWeights`: more posts go where they reach more,
 * fewer where they reach less. A post there links to the sponsor directly,
 * so no click is counted (shared `countsClicks`); replies are left out,
 * since the weight decides where posts go.
 */
async function reviewCommunities(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<Change | null> {
  if (!postsToMetCommunity(account.platform)) return null
  const communities = activeCommunities(await communitiesOf(ctx, account._id))
  if (communities.length < 2) return null
  const since = now - PILLAR_WINDOW_DAYS * DAY_MS
  const tally = new Map<string, { items: number; reach: number }>()
  const add = (name: string | undefined, numbers: ItemRead | undefined) => {
    const community = name === undefined ? undefined : communities.find((candidate) => sameCommunity(candidate.name, name))
    if (!community) return
    // A post whose reach was not read says nothing of its community, so it is not one of the items scored.
    const reach = numbers === undefined ? null : reachOf(numbers.counts)
    if (reach === null) return
    const entry = tally.get(community.name) ?? { items: 0, reach: 0 }
    tally.set(community.name, { items: entry.items + 1, reach: entry.reach + reach })
  }
  const posts = await ctx.db
    .query('posts')
    .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'measured'))
    .collect()
  for (const post of posts) {
    if (post.posted === undefined || post.posted.at < since || post.removedAt !== undefined) continue
    add(post.community, post.numbers)
  }
  const total = communities.reduce((sum, community) => sum + community.weight, 0)
  const scores = communities.map((community) => {
    const entry = tally.get(community.name) ?? { items: 0, reach: 0 }
    // Reach is the one number every community's posts carry, so nothing is left to break a tie on it.
    return { name: community.name, score: entry.items === 0 ? 0 : entry.reach / entry.items, tiebreak: 0, items: entry.items }
  })
  const shift = shiftWeights(
    communities.map((community) => ({ name: community.name, weight: community.weight / total })),
    scores
  )
  if (!shift) return null
  for (const community of communities) {
    const weight = shift.weights.find((entry) => entry.name === community.name)?.weight
    if (weight === undefined) throw new Error(`community ${community.name} lost its weight in the shift`)
    await ctx.db.patch(community._id, { weight })
  }
  const label = (name: string) => communityLabel(account.platform, name)
  const { up, down } = shift.change
  const scoreOf = (name: string) => {
    const score = scores.find((entry) => entry.name === name)
    if (!score) throw new Error(`community ${name} moved without a score`)
    return score
  }
  const weightOf = (name: string) => shift.weights.find((entry) => entry.name === name)?.weight ?? 0
  await ctx.db.insert('journal', {
    accountId: account._id,
    kind: 'community_weights',
    actor: 'analyst',
    text: `${label(up)} gets ${percent(weightOf(up))}% of the posts, and ${label(down)} ${percent(weightOf(down))}%.`,
    reason:
      `Over the last ${PILLAR_WINDOW_DAYS} days ${label(up)} reached ${grouped(scoreOf(up).score)} per post over ${scoreOf(up).items} ` +
      `and ${label(down)} ${grouped(scoreOf(down).score)} over ${scoreOf(down).items}.`,
    evidence: {
      postIds: [],
      signalIds: [],
      numbers: [
        { label: `${label(up)} reach per post`, value: Math.round(scoreOf(up).score) },
        { label: `${label(down)} reach per post`, value: Math.round(scoreOf(down).score) },
        { label: `${label(up)} weight (%)`, value: percent(weightOf(up)) },
        { label: `${label(down)} weight (%)`, value: percent(weightOf(down)) },
      ],
    },
    createdAt: now,
  })
  return { phrase: `sent more posts to ${label(up)} and fewer to ${label(down)}` }
}

/** Where an account stands against the goal: what its last span brought against the span before. */
export interface GoalStanding {
  windowDays: number
  line: GrowthLine
  /** What the account's reach line counts (shared `ACCOUNT_REACH_LABELS`): karma, followers or likes. */
  reachLabel: string
}

/**
 * The goal note's words: the clicks on links to the product this span and
 * the karma or followers gained, each against the span before. A number the
 * account's platform does not count is left out. The goal itself (shared
 * `workspaceGoal`) is said beside it, never in it.
 */
export function goalNoteText(standing: GoalStanding): string {
  const { windowDays, line } = standing
  const span = `in the last ${windowDays} days`
  const before = `in the ${windowDays} days before`
  const clicks = (count: number, was: number | null) => {
    const said = `${grouped(count)} ${count === 1 ? 'click' : 'clicks'} on links to the product ${span}`
    if (was === null) return `${said}.`
    if (count === was) return `${said}, the same as ${before}.`
    return `${said}, ${count > was ? 'up' : 'down'} from ${grouped(was)} ${before}.`
  }
  const signed = (count: number) => `${count < 0 ? '−' : '+'}${grouped(Math.abs(count))}`
  const gained = (count: number, was: number | null) =>
    `${standing.reachLabel} ${signed(count)} ${span}${was === null ? '' : `, against ${signed(was)} ${before}`}.`
  const parts = [
    ...(line.clicks === null ? [] : [clicks(line.clicks, line.before.clicks)]),
    ...(line.gained === null ? [] : [gained(line.gained, line.before.gained)]),
  ]
  return parts.length === 0 ? `Nothing read yet ${span}.` : parts.join(' ')
}

/**
 * The goal note every review leaves, changes or not: where the account stands
 * against the workspace's goal (core/growth.ts `growthOver`, this span
 * against the one before). It supersedes the note of the review before.
 */
async function writeGoalNote(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<Id<'memories'>> {
  const text = goalNoteText({
    windowDays: STANDING_WINDOW_DAYS,
    line: await growthOver(ctx, account, now, STANDING_WINDOW_DAYS),
    reachLabel: ACCOUNT_REACH_LABELS[account.platform],
  })
  const noteId = await ctx.db.insert('memories', {
    accountId: account._id,
    kind: 'goal_note',
    text,
    actor: 'analyst',
    evidence: { postIds: [], signalIds: [] },
    status: 'active',
    createdAt: now,
  })
  await supersedeOthers(ctx, { _id: noteId, accountId: account._id, kind: 'goal_note' }, () => true)
  return noteId
}

/**
 * The weekly review, in order: pillar weights, then community weights. Each
 * change writes its journal entry; the review then stamps
 * `strategy.reviewedAt` and, when anything changed, posts one chat message
 * naming the changes. A change to the pillar weights also leaves a learning,
 * which supersedes the account's older learning on the same subject. Nothing
 * changed: no message and no journal entry, only the stamp and the goal
 * note, which every review leaves.
 */
export async function reviewStrategy(ctx: MutationCtx, account: Doc<'accounts'>, now: number): Promise<ReviewOutcome> {
  const posts = await ctx.db
    .query('posts')
    .withIndex('by_account', (q) => q.eq('accountId', account._id))
    .collect()
  // No strategy yet: an empty weight list reads as equal shares (shared `pillarWeights`).
  let strategy: Strategy = account.strategy ?? { pillarWeights: [] }
  const changes: Change[] = []

  const pillars = await reviewPillars(ctx, account, strategy, posts, now)
  if (pillars) {
    strategy = pillars.strategy
    changes.push(pillars.change)
  }
  const communities = await reviewCommunities(ctx, account, now)
  if (communities) changes.push(communities)

  const goalNoteId = await writeGoalNote(ctx, account, now)

  await ctx.db.patch(account._id, { strategy: { ...strategy, reviewedAt: now } })
  if (changes.length > 0) {
    await ctx.db.insert('messages', {
      accountId: account._id,
      author: 'account',
      text: `I reviewed my strategy: I ${joinAnd(changes.map((change) => change.phrase))}. The Strategy page has the reasons.`,
      createdAt: now,
    })
  }
  return { changes: changes.length, goalNoteId }
}

/**
 * What the strategy page reads: the workspace's goal with the account's
 * newest goal note, its learnings, active and superseded, the newest journal
 * entries with the titles of the signals they name, and its newest strategy
 * review job, read by its own index: the hourly signal polls and the daily
 * pulls bury a weekly review among the account's newest jobs within days.
 */
export async function strategyView(
  ctx: Reader,
  account: Doc<'accounts'>
): Promise<{
  goal: { text: string; note: Doc<'memories'> | null }
  learnings: Doc<'memories'>[]
  journal: Doc<'journal'>[]
  signals: Pick<Doc<'signals'>, '_id' | 'title'>[]
  reviewJob: Doc<'jobs'> | null
}> {
  const memories = await ctx.db
    .query('memories')
    .withIndex('by_account_status', (q) => q.eq('accountId', account._id))
    .collect()
  const journal = await ctx.db
    .query('journal')
    .withIndex('by_account_time', (q) => q.eq('accountId', account._id))
    .order('desc')
    .take(JOURNAL_PAGE)
  const reviewJob = await ctx.db
    .query('jobs')
    .withIndex('by_account_kind', (q) => q.eq('accountId', account._id).eq('kind', 'review_strategy'))
    .order('desc')
    .first()
  // The signals the journal's evidence names (a swapped concept's old and new signal), so the page can say
  // them by title. A used signal never ages out (internal/schedule.ts), so one that is gone was deleted by
  // hand, and its entry names it no more.
  const signals: Pick<Doc<'signals'>, '_id' | 'title'>[] = []
  for (const signalId of new Set(journal.flatMap((entry) => entry.evidence.signalIds))) {
    const signal = await ctx.db.get(signalId)
    if (signal) signals.push({ _id: signal._id, title: signal.title })
  }
  const workspace = await workspaceOf(ctx, account)
  const [note] = await activeEntries(ctx, account._id, 'goal_note')
  return {
    goal: { text: workspaceGoal(workspace.sponsorName), note: note ?? null },
    learnings: memories.filter((memory) => memory.kind === 'learning'),
    journal,
    signals,
    reviewJob,
  }
}
