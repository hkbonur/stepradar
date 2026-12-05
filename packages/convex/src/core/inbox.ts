import {
  COMPETITOR_COMMUNITIES,
  EXTENSION_SEEN_MS,
  JOB_KIND_LABELS,
  JOB_KIND_LIST,
  LISTEN_COMMAND,
  PLATFORM_KIND_LABELS,
  REPLY_FRESH_MS,
  BACKLINK_KIND_LABELS,
  accountInWords,
  byBacklinkPriority,
  communityLabel,
  extensionSeen,
  handleOf,
  nextMessageAt,
  placeLabel,
  placeOf,
  profileLink,
  staleAt,
  type CompetitorSite,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { accountRefOf, type AccountRef } from './accounts'
import { backlinkRowOf, draftedTimes } from './backlinkList'
import { nextProspectMessageAt, segmentsOf } from './prospects'
import { BACKLINK_WAITS, backlinkWaits, type BacklinkWait } from './backlinkOutreach'
import { listens } from './budget'
import { extensionStatus } from './extension'
import { JOBS_READ, sweepOf } from './jobs'
import { failedForNoSession, sessionStatus } from './model'
import { postingByReply, whyNoSubmit, type PostingState } from './posting'
import { replyRowsOf, repliesWithStatus, type ReplyRow } from './replies'
import { readsThroughExtension } from './requests'
import { requireWorkspace, workspaceOf } from './workspace'
import { providersMode } from '../lib/env'
import { cannotRead, platformReader } from '../providers/platforms'

/**
 * The inbox (CONTEXT.md, "Inbox"), the operator's first page: what only they
 * can do before Stepradar goes on (the blockers, each closing by itself once
 * Stepradar sees the step taken), then one list across accounts of the reply
 * drafts, the comments with their drafted answers and the switchers, the one
 * going stale soonest first; and the status of what Stepradar works with.
 * The list carries what a row shows; the open item reads the rest by its id
 * (`inboxItem`).
 */

type Reader = { db: QueryCtx['db'] }

/** Something only the operator can do before Stepradar can go on (CONTEXT.md, "Blocker"), in words, with what to do. */
export type Blocker =
  | { kind: 'session'; title: string; text: string; command: string }
  | { kind: 'extension'; title: string; text: string }
  | { kind: 'subreddits'; title: string; text: string; accountId: Id<'accounts'> }
  | { kind: 'unreadable'; title: string; text: string; accountId: Id<'accounts'> }
  | { kind: 'job'; title: string; text: string; jobId: Id<'jobs'>; accountId: Id<'accounts'> }
  | { kind: 'community'; title: string; text: string; site: CompetitorSite }
  | { kind: 'backlinks'; title: string; text: string }
  | { kind: 'prospects'; title: string; text: string; segmentId: Id<'segments'> }
  | { kind: 'ai_answers'; title: string; text: string }

/** Where a waiting comment's answer stands: drafted, being drafted, or not coming, since the account's replies are off or it is paused. */
export type CommentAnswerKind = 'draft' | 'drafting' | 'replies_off' | 'paused'

/**
 * What every row of the list shows: whose (no account's for a switcher found
 * in a competitor community), where in words, what, and when it was found
 * and goes stale (null where nothing goes stale).
 */
interface Row {
  account: AccountRef | null
  place: string
  community: string | null
  title: string
  summary: string | null
  createdAt: number
  staleAt: number | null
}

export type InboxItem =
  | (Row & { kind: 'reply'; id: Id<'replies'>; posting: PostingState['kind'] | null })
  | (Row & { kind: 'comment'; id: Id<'comments'>; answer: CommentAnswerKind })
  | (Row & { kind: 'switcher'; id: Id<'switchers'> })
  | (Row & { kind: 'backlink'; id: Id<'backlinks'> })
  | (Row & { kind: 'prospect'; id: Id<'prospects'> })

export async function inboxView(ctx: Reader, now: number) {
  const accounts = await ctx.db.query('accounts').collect()
  const items: InboxItem[] = []
  for (const account of accounts) items.push(...(await accountItems(ctx, account, now)))
  items.push(...(await switcherItems(ctx, accounts)))
  // Soonest stale first, then the oldest; what never goes stale after everything that does.
  items.sort((a, b) => (a.staleAt ?? Infinity) - (b.staleAt ?? Infinity) || a.createdAt - b.createdAt)
  // Backlinks come after everything else (ADR 0014, decision 7).
  items.push(...(await backlinkItems(ctx, now)))
  // New prospects after the backlinks, best first (ADR 0020, decision 9).
  items.push(...(await prospectItems(ctx)))
  const session = await sessionStatus(ctx, now)
  const extension = await extensionStatus(ctx)
  // The accounts whose reads wait on the extension (Reddit, X, LinkedIn): the ones it reads for and that are not paused.
  const onExtension = accounts.filter((account) => !account.paused && readsThroughExtension(account))
  const workspace = await ctx.db.query('workspaces').first()
  const failed = await failures(ctx, accounts, workspace)
  const blockers = [
    ...sessionBlocker(session, failed),
    ...extensionBlocker(extension.lastClaimAt, extension.tokenMadeAt, onExtension, now),
    ...subredditBlockers(onExtension),
    ...unreadableBlockers(accounts),
    ...failed.flatMap(({ error, blocker }) => (blocker === null || failedForNoSession(error) ? [] : [blocker])),
    ...aiAnswerPassBlockers(workspace),
  ]
  return {
    blockers,
    items,
    status: {
      extension: { needed: onExtension.length > 0, paired: extension.tokenMadeAt !== null, lastSeenAt: extension.lastClaimAt },
      // Only real mode asks the session anything; the tests and the demo seed run on the mock.
      session: { needed: providersMode() === 'real', listening: session.listening, lastSeenAt: session.lastSeenAt },
      lastSweep: await lastSweep(ctx, accounts),
    },
    count: blockers.length + items.length,
  }
}

/** The account's reply drafts and waiting comments as rows; a comment's drafted answer shows with its comment, not on its own. */
async function accountItems(ctx: Reader, account: Doc<'accounts'>, now: number): Promise<InboxItem[]> {
  const ref = accountRefOf(account)
  const drafts = await repliesWithStatus(ctx, account._id, 'draft')
  const posting = await postingByReply(ctx, account._id, now)
  const comments = await ctx.db
    .query('comments')
    .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'new'))
    .collect()
  const rows: InboxItem[] = []
  const answers = new Set<Id<'replies'>>()
  for (const comment of comments) {
    const answer = await answerOf(ctx, account, comment)
    if (answer !== null) answers.add(answer._id)
    rows.push({
      kind: 'comment',
      id: comment._id,
      account: ref,
      place: placeWords(account, comment.community ?? null),
      community: comment.community ?? null,
      title: comment.text,
      summary: null,
      answer: commentAnswerKind(account, answer),
      createdAt: comment.postedAt,
      // A drafted answer goes stale as any draft does; without one, the comment is let go once it is too old to answer.
      staleAt: answer?.status === 'draft' ? staleAt(answer) : comment.postedAt + REPLY_FRESH_MS.comment,
    })
  }
  for (const reply of drafts) {
    if (answers.has(reply._id)) continue
    rows.push({
      kind: 'reply',
      id: reply._id,
      account: ref,
      place: placeWords(account, reply.thread.community),
      community: reply.thread.community,
      title: reply.thread.title ?? reply.thread.text,
      summary: reply.judgeNote ?? null,
      posting: posting[reply._id]?.kind ?? null,
      createdAt: reply.writtenAt ?? reply.heardAt,
      staleAt: staleAt(reply),
    })
  }
  return rows
}

/** Where an item of an account is, in words: its community as its platform writes it, else the account's place. */
function placeWords(account: Doc<'accounts'>, community: string | null): string {
  return community === null ? placeLabel(placeOf(account)) : communityLabel(account.platform, community)
}

/** The reply answering a comment, if one was heard for it. */
function answerOf(ctx: Reader, account: Doc<'accounts'>, comment: Doc<'comments'>): Promise<Doc<'replies'> | null> {
  return ctx.db
    .query('replies')
    .withIndex('by_account_target', (q) => q.eq('accountId', account._id).eq('inReplyTo', comment.externalId))
    .first()
}

function commentAnswerKind(account: Doc<'accounts'>, answer: Doc<'replies'> | null): CommentAnswerKind {
  if (answer?.status === 'draft') return 'draft'
  if (answer !== null) return 'drafting'
  if (account.paused) return 'paused'
  if (!listens(account)) return 'replies_off'
  return 'drafting'
}

/** The people stuck with a competitor who wait for the operator; nothing makes one stale. */
async function switcherItems(ctx: Reader, accounts: Doc<'accounts'>[]): Promise<InboxItem[]> {
  const byId = new Map(accounts.map((account) => [account._id, account]))
  const waiting = await ctx.db
    .query('switchers')
    .withIndex('by_status', (q) => q.eq('status', 'new'))
    .collect()
  const rows: InboxItem[] = []
  for (const switcher of waiting) {
    const found = await foundBy(ctx, switcher, byId)
    rows.push({
      kind: 'switcher',
      id: switcher._id,
      account: found.account === null ? null : accountRefOf(found.account),
      place: found.place,
      community: switcher.community,
      title: `${found.who} is stuck with ${switcher.stuckWith.competitor}`,
      summary: switcher.stuckWith.problem,
      createdAt: switcher.foundAt,
      staleAt: null,
    })
  }
  return rows
}

/** The backlinks that may wait on the operator: new, contacted (a site answer, a follow-up) and lost. */
async function openBacklinks(ctx: Reader): Promise<Doc<'backlinks'>[]> {
  const rows: Doc<'backlinks'>[] = []
  for (const kind of ['new', 'contacted', 'lost'] as const)
    rows.push(
      ...(await ctx.db
        .query('backlinks')
        .withIndex('by_status', (q) => q.eq('status.kind', kind))
        .collect())
    )
  return rows
}

/** The line a backlink's row says under its title: why it waits on the operator. */
function backlinkWaitWords(backlink: Doc<'backlinks'>, wait: BacklinkWait): string {
  switch (wait) {
    case 'new':
      return `${BACKLINK_KIND_LABELS[backlink.kind]}: ${backlink.why}`
    case 'answer': {
      const answer = backlink.siteAnswer
      if (answer === undefined) throw new Error(`backlink ${backlink._id} waits on an answer it does not have`)
      return answer.kind === 'declined' ? 'They said no: mark it, and the site is never kept again.' : `They wrote back: ${answer.summary}`
    }
    case 'lost':
      return 'The page lost your product: ask them once to put it back, or let it go.'
    case 'follow_up':
      return 'No answer a week after you wrote: draft the one follow-up.'
  }
}

/**
 * The backlinks that wait on the operator (core `backlinkWaits`): a site
 * answer, a lost one, a follow-up due, then the new ones, pages an AI
 * Overview cites, independent sites and round-ups first, then best placed (shared
 * `byBacklinkPriority`). Found for the workspace,
 * so no account's, and never stale.
 */
async function backlinkItems(ctx: Reader, now: number): Promise<InboxItem[]> {
  const waiting = (await openBacklinks(ctx)).flatMap((backlink) => {
    const wait = backlinkWaits(backlink, now)
    return wait === null ? [] : [{ backlink, wait }]
  })
  if (waiting.length === 0) return []
  const { sponsorProfile, affiliateProgram } = await requireWorkspace(ctx)
  const byPriority = byBacklinkPriority({ competitors: sponsorProfile.competitors, affiliateProgram: affiliateProgram !== undefined })
  return waiting
    .sort((a, b) => BACKLINK_WAITS.indexOf(a.wait) - BACKLINK_WAITS.indexOf(b.wait) || byPriority(a.backlink, b.backlink))
    .map(({ backlink, wait }) => ({
      kind: 'backlink',
      id: backlink._id,
      account: null,
      place: backlink.host,
      community: null,
      title: backlink.title,
      summary: backlinkWaitWords(backlink, wait),
      createdAt: backlink.foundAt,
      staleAt: null,
    }))
}

/** The new prospects, the best fit first, then the best placed on Google; found for the workspace, so no account's, and never stale. */
async function prospectItems(ctx: Reader): Promise<InboxItem[]> {
  const rows = await ctx.db
    .query('prospects')
    .withIndex('by_status', (q) => q.eq('status.kind', 'new'))
    .collect()
  return rows
    .sort((a, b) => b.fit - a.fit || a.google.position - b.google.position)
    .map((prospect) => ({
      kind: 'prospect',
      id: prospect._id,
      account: null,
      place: prospect.host,
      community: null,
      title: prospect.name,
      summary: prospect.why,
      createdAt: prospect.foundAt,
      staleAt: null,
    }))
}

/**
 * Where a switcher was found and how they are named there: by an account's
 * listener, under its platform's handle and on its place, or in a competitor
 * community, by the name the site shows, with their page where it has one.
 */
async function foundBy(
  ctx: Reader,
  switcher: Doc<'switchers'>,
  accounts: ReadonlyMap<Id<'accounts'>, Doc<'accounts'>>
): Promise<{ account: Doc<'accounts'> | null; place: string; site: string; who: string; profileUrl: string | null }> {
  if (switcher.accountId !== undefined) {
    const account = accounts.get(switcher.accountId) ?? (await ctx.db.get(switcher.accountId))
    if (account === null) throw new Error(`switcher ${switcher._id} has no account`)
    return {
      account,
      place: placeWords(account, switcher.community),
      site: placeLabel(placeOf(account)),
      who: handleOf({ platform: account.platform, handle: switcher.author.handle }),
      profileUrl: profileLink(placeOf(account), switcher.author.handle),
    }
  }
  if (switcher.competitorCommunityId === undefined) throw new Error(`switcher ${switcher._id} was found nowhere`)
  const community = await ctx.db.get(switcher.competitorCommunityId)
  if (community === null) throw new Error(`switcher ${switcher._id} has no competitor community`)
  const { name } = COMPETITOR_COMMUNITIES[community.site]
  return { account: null, place: name, site: name, who: switcher.author.handle, profileUrl: switcher.profileUrl ?? null }
}

/**
 * A failure the inbox may block on: its error and when, and the blocker it
 * raises (null for one that raises none of its own), until later work of its
 * kind replaces it. One that failed for want of a session raises the session
 * blocker instead.
 */
interface Failure {
  error: string
  at: number
  blocker: Blocker | null
}

/**
 * What failed and still stands: each account's latest job of a kind, which
 * blocks when it failed with a refusal, whose words say what to do; each
 * competitor community that is on and whose last pass failed, with why,
 * until a pass reads again (core/competitors.ts); and the last backlink
 * pass, when it failed, in red with Retry, until a pass reads again
 * (core/backlinks.ts).
 */
async function failures(ctx: Reader, accounts: Doc<'accounts'>[], workspace: Doc<'workspaces'> | null): Promise<Failure[]> {
  const jobs = (await failedJobs(ctx, accounts)).map(({ job, account }): Failure => ({
    error: job.error ?? '',
    at: job.finishedAt ?? job.createdAt,
    blocker:
      job.refused === true
        ? {
            kind: 'job',
            title: `${JOB_KIND_LABELS[job.kind]} failed for ${accountInWords(account)}`,
            text: job.error ?? 'It failed without saying why.',
            jobId: job._id,
            accountId: account._id,
          }
        : null,
  }))
  const communities = (await ctx.db.query('competitorCommunities').collect()).flatMap(({ enabled, lastPass, site }): Failure[] =>
    enabled && lastPass?.kind === 'failed'
      ? [
          {
            error: lastPass.error,
            at: lastPass.at,
            blocker: { kind: 'community', title: `Reading ${COMPETITOR_COMMUNITIES[site].name} failed`, text: lastPass.error, site },
          },
        ]
      : []
  )
  const pass = workspace?.backlinkPass
  const backlinks: Failure[] =
    pass?.kind === 'failed'
      ? [{ error: pass.error, at: pass.at, blocker: { kind: 'backlinks', title: 'Finding backlinks failed', text: pass.error } }]
      : []
  const segments = workspace === null ? [] : await segmentsOf(ctx, workspace._id)
  const prospects = segments.flatMap(({ _id, who, pass: last }): Failure[] =>
    last?.kind === 'failed'
      ? [
          {
            error: last.error,
            at: last.at,
            blocker: { kind: 'prospects', title: `Finding prospects failed: ${who}`, text: last.error, segmentId: _id },
          },
        ]
      : []
  )
  return [...jobs, ...communities, ...backlinks, ...prospects]
}

/**
 * The latest finished job of each kind for each account that is not paused,
 * when it failed: a failure later work of its kind did not replace. A paused
 * account runs nothing, so its failure would never close.
 */
async function failedJobs(ctx: Reader, accounts: Doc<'accounts'>[]): Promise<{ job: Doc<'jobs'>; account: Doc<'accounts'> }[]> {
  const failed = []
  for (const account of accounts) {
    if (account.paused) continue
    for (const kind of JOB_KIND_LIST) {
      const jobs = await ctx.db
        .query('jobs')
        .withIndex('by_account_kind', (q) => q.eq('accountId', account._id).eq('kind', kind))
        .order('desc')
        .take(JOBS_READ)
      const latest = jobs.find((job) => job.status === 'done' || job.status === 'failed')
      if (latest?.status === 'failed') failed.push({ job: latest, account })
    }
  }
  return failed
}

/**
 * No session listens while the agents need one: asks wait for it, or a job
 * or a competitor community's pass failed since nobody answered in time.
 * Closes once a session listens.
 */
function sessionBlocker(
  session: { listening: boolean; lastSeenAt: number | null; waiting: number },
  failed: { error: string; at: number }[]
): Blocker[] {
  if (session.listening) return []
  // Only what failed since a session was last seen: one seen after it closed this.
  const gaveUp = failed.filter((failure) => failedForNoSession(failure.error) && failure.at > (session.lastSeenAt ?? 0)).length
  if (session.waiting === 0 && gaveUp === 0) return []
  const what =
    session.waiting > 0
      ? `${session.waiting} ${session.waiting === 1 ? 'ask of the agents waits' : 'asks of the agents wait'} to be answered`
      : 'the last work waited for an answer and stopped'
  return [
    {
      kind: 'session',
      title: 'Claude Code is not listening',
      text: `No Claude session answers for Stepradar, so ${what}. Run this in Claude Code:`,
      command: LISTEN_COMMAND,
    },
  ]
}

/** Names in a sentence: "Reddit", "Reddit and X", "Reddit, X and LinkedIn". */
function inWords(names: string[]): string {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/**
 * The extension is needed and not there: never paired, or silent past
 * EXTENSION_SEEN_MS. Closes once it asks for work again.
 */
function extensionBlocker(lastClaimAt: number | null, tokenMadeAt: number | null, onExtension: Doc<'accounts'>[], now: number): Blocker[] {
  const [first] = onExtension
  if (first === undefined) return []
  const handles = onExtension.map((account) => handleOf(account))
  const who = inWords(handles)
  const sites = inWords([...new Set(onExtension.map((account) => PLATFORM_KIND_LABELS[account.platform]))])
  if (tokenMadeAt === null || lastClaimAt === null) {
    return [
      {
        kind: 'extension',
        title: 'The Chrome extension is not connected',
        text: `${who} ${onExtension.length === 1 ? 'reads' : 'read'} ${sites} through it, so nothing is read there yet. Make its token in Settings and paste it into the extension.`,
      },
    ]
  }
  if (extensionSeen(lastClaimAt, now)) return []
  return [
    {
      kind: 'extension',
      title: 'The Chrome extension has gone quiet',
      text: `It has not asked for work in over ${EXTENSION_SEEN_MS / 60_000} minutes, so ${sites} sweeps wait. Open Chrome, signed in to ${PLATFORM_KIND_LABELS[first.platform]} as ${handleOf(first)}.`,
    },
  ]
}

/**
 * A Reddit account that answers people and listens in no subreddit: its
 * sweep only searches Reddit (core/listening.ts `askToListen`). Closes once
 * the operator saves a subreddit on its page.
 */
function subredditBlockers(onExtension: Doc<'accounts'>[]): Blocker[] {
  return (
    onExtension
      // Only a Reddit account names its subreddits; X and LinkedIn have none to name (ADR 0013).
      .filter((account) => account.platform === 'reddit' && listens(account) && (account.listensIn ?? []).length === 0)
      .map((account) => ({
        kind: 'subreddits',
        title: `${handleOf(account)} listens in no subreddit yet`,
        text: 'Add the subreddits it listens in on its page. Until then the extension only searches Reddit for your product profile’s words.',
        accountId: account._id,
      }))
  )
}

/**
 * An account that listens where no reader can search (a forum that is not
 * Discourse): the hourly sweep skips it without a job, so without this
 * blocker it would listen nowhere and say nothing.
 */
function unreadableBlockers(accounts: Doc<'accounts'>[]): Blocker[] {
  return accounts
    .filter((account) => !account.paused && listens(account) && !readsThroughExtension(account))
    .filter((account) => platformReader(placeOf(account)).search === undefined)
    .map((account) => ({
      kind: 'unreadable',
      title: `${handleOf(account)} listens nowhere`,
      text: `${cannotRead(placeOf(account), 'search')} Pause the account on its page, or add one on a forum Stepradar reads.`,
      accountId: account._id,
    }))
}

/** An AI answer pass that failed, with why, in red with Retry, until a pass reads again (ADR 0015, decision 7). It asks no session. */
function aiAnswerPassBlockers(workspace: Doc<'workspaces'> | null): Blocker[] {
  const pass = workspace?.aiAnswerPass
  return pass?.kind === 'failed' ? [{ kind: 'ai_answers', title: 'Reading AI answers failed', text: pass.error }] : []
}

/** The newest sweep across the accounts that read something, with what it read and kept; null before the first. */
async function lastSweep(ctx: Reader, accounts: Doc<'accounts'>[]) {
  let newest: { at: number; account: AccountRef; read: number; kept: number } | null = null
  for (const account of accounts) {
    const jobs = await ctx.db
      .query('jobs')
      .withIndex('by_account_kind', (q) => q.eq('accountId', account._id).eq('kind', 'listen'))
      .order('desc')
      .take(JOBS_READ)
    for (const job of jobs) {
      const sweep = sweepOf(job)
      if (sweep === null) continue
      const at = job.finishedAt ?? job.createdAt
      if (newest === null || at > newest.at) newest = { at, account: accountRefOf(account), read: sweep.read, kept: sweep.kept }
      break
    }
  }
  return newest
}

/** How the operator posts a draft: Post to Reddit, with where its last Submit stands, or by hand and say so. */
export type PostWay = { kind: 'submit'; state: PostingState | null } | { kind: 'by_hand' }

/** A draft as the open item shows it: the row, and how it goes out. */
async function draftOf(ctx: Reader, account: Doc<'accounts'>, reply: Doc<'replies'>, now: number) {
  const [row] = replyRowsOf([reply], now)
  if (row === undefined) throw new Error(`reply ${reply._id} has no row`)
  const post: PostWay =
    whyNoSubmit(account, reply) === null
      ? { kind: 'submit', state: (await postingByReply(ctx, account._id, now))[reply._id] ?? null }
      : { kind: 'by_hand' }
  return { reply: row, post }
}

/** A comment's answer as the open item shows it: the draft and how it goes out, or why none waits. */
export type CommentAnswer =
  | { kind: 'draft'; reply: ReplyRow; post: PostWay }
  | { kind: 'drafting' }
  | { kind: 'replies_off' }
  | { kind: 'paused' }

async function commentAnswerOf(ctx: Reader, account: Doc<'accounts'>, answer: Doc<'replies'> | null, now: number): Promise<CommentAnswer> {
  const kind = commentAnswerKind(account, answer)
  if (kind !== 'draft') return { kind }
  if (answer === null) throw new Error('a drafted answer with no reply')
  return { kind, ...(await draftOf(ctx, account, answer, now)) }
}

/** Which item the open pane reads (`inboxItem`). */
export type ItemRef =
  | { kind: 'reply'; id: Id<'replies'> }
  | { kind: 'comment'; id: Id<'comments'> }
  | { kind: 'switcher'; id: Id<'switchers'> }
  | { kind: 'backlink'; id: Id<'backlinks'> }
  | { kind: 'prospect'; id: Id<'prospects'> }

/**
 * One item of the list, whole, for the open pane: a draft with its thread
 * and how it goes out; a comment with its answer; a switcher with their post
 * and where to write to them; a backlink with how to reach its site and what
 * the writer may draft. Null once it no longer waits.
 */
export async function inboxItem(ctx: Reader, ref: ItemRef, now: number) {
  switch (ref.kind) {
    case 'reply': {
      const reply = await ctx.db.get(ref.id)
      if (reply === null || reply.status !== 'draft') return null
      const account = await accountOf(ctx, reply.accountId)
      // The brief says the sponsor's name where its call leaves it out.
      const { sponsorName } = await workspaceOf(ctx, account)
      return { kind: 'reply' as const, account: accountRefOf(account), sponsorName, ...(await draftOf(ctx, account, reply, now)) }
    }
    case 'comment': {
      const comment = await ctx.db.get(ref.id)
      if (comment === null || comment.status !== 'new') return null
      const account = await accountOf(ctx, comment.accountId)
      return {
        kind: 'comment' as const,
        account: accountRefOf(account),
        comment,
        answer: await commentAnswerOf(ctx, account, await answerOf(ctx, account, comment), now),
      }
    }
    case 'switcher': {
      const switcher = await ctx.db.get(ref.id)
      if (switcher === null || switcher.status !== 'new') return null
      const { account, ...found } = await foundBy(ctx, switcher, new Map())
      return {
        kind: 'switcher' as const,
        account: account === null ? null : accountRefOf(account),
        switcher,
        ...found,
      }
    }
    case 'backlink': {
      const backlink = await ctx.db.get(ref.id)
      if (backlink === null || backlinkWaits(backlink, now) === null) return null
      const workspace = await ctx.db.get(backlink.workspaceId)
      if (workspace === null) throw new Error(`backlink ${backlink._id} has no workspace`)
      return {
        kind: 'backlink' as const,
        backlink: backlinkRowOf(backlink, workspace, now),
        sponsorName: workspace.sponsorName,
        nextMessageAt: nextMessageAt(draftedTimes(await ctx.db.query('backlinks').collect(), null), now),
      }
    }
    case 'prospect': {
      const prospect = await ctx.db.get(ref.id)
      if (prospect === null || prospect.status.kind !== 'new') return null
      const segment = await ctx.db.get(prospect.segmentId)
      return {
        kind: 'prospect' as const,
        prospect,
        segment: segment === null ? null : { who: segment.who, language: segment.language },
        nextMessageAt: nextProspectMessageAt(await ctx.db.query('prospects').collect(), now),
      }
    }
  }
}

async function accountOf(ctx: Reader, accountId: Id<'accounts'>): Promise<Doc<'accounts'>> {
  const account = await ctx.db.get(accountId)
  if (account === null) throw new Error(`account ${accountId} not found`)
  return account
}
