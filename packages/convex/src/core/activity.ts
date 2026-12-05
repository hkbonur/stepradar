import {
  COMPETITOR_COMMUNITIES,
  LISTEN_COMMAND,
  accountInWords,
  communityLabel,
  extensionSeen,
  placeLabel,
  placeOf,
  plural,
  type JobKind,
} from '@stepradar/shared'
import { z } from 'zod'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { aiAnswerPassView, nextAiAnswerPass } from './aiAnswers'
import { nextPass, passView } from './backlinkList'
import { listens } from './budget'
import { commentTargets } from './comments'
import { extensionStatus } from './extension'
import { ACTION_LIMIT_MS, RUN_GAP_MS, sweepOf } from './jobs'
import { CLAIM_MS as ASK_CLAIM_MS, failedForNoSession, sessionStatus, waitedForSession } from './model'
import { CLAIM_MS as REQUEST_CLAIM_MS, readsThroughExtension } from './requests'
import { RHYTHMS, rhythmMs } from './rhythm'
import { providersMode } from '../lib/env'
import { platformReader } from '../providers/platforms'

/**
 * Activity (CONTEXT.md, "Activity"): what Stepradar's agents do behind the
 * scenes, so the operator sees them work without opening Settings. What runs
 * now (a job, a read the extension claimed, an ask Claude Code claimed), what
 * runs next by the crons' clock, and what ran since the start of the
 * operator's day, a line per sweep rather than per place, so an hour of
 * places read with nobody in them is one line. Read only: it changes nothing.
 */

type Reader = { db: QueryCtx['db'] }

/** A run of text in a line; `strong` marks what the operator looks for: who was kept. */
export type ActivityPart = { text: string; strong?: true }

/**
 * A line of what ran: done, done and kept someone, waiting on the operator
 * (amber, with what to do) or failed (red, with the error).
 */
export type ActivityTone = 'done' | 'kept' | 'waits' | 'failed'

export interface ActivityLine {
  key: string
  at: number
  tone: ActivityTone
  parts: ActivityPart[]
  note: string | null
}

/**
 * What runs now: at work; held, a job that waits for the session another line
 * says is away; or waiting on the operator, with what to do.
 */
export interface NowLine {
  key: string
  since: number
  tone: 'working' | 'held' | 'waits'
  text: string
}

/** When a cron runs again: at a time, due now (its time passed), or only its rhythm when it has not run yet. */
export type NextWhen = { kind: 'at'; at: number } | { kind: 'due' } | { kind: 'every'; words: string }

export interface NextLine {
  key: string
  text: string
  when: NextWhen
}

/** The header's word: something runs, something waits on the operator, or all is quiet until the next run. */
export type ActivityState = 'working' | 'waits' | 'idle'

const HOUR_MS = 60 * 60_000

/** The crons' rhythm (core/rhythm.ts, which crons.ts runs by), for what runs next. */
const LISTEN_EVERY_MS = rhythmMs(RHYTHMS.listen)
const REDDIT_COMMENTS_EVERY_MS = rhythmMs(RHYTHMS.redditComments)
const COMPETITORS_EVERY_MS = rhythmMs(RHYTHMS.competitors)

/** A rhythm in words, for a cron that has not run yet today. */
function everyWords(every: number): string {
  if (every < HOUR_MS) return `every ${every / 60_000} min`
  return every === HOUR_MS ? 'every hour' : `every ${every / HOUR_MS} hours`
}

const sweepResult = z.object({ skipped: z.string() })
const writeResult = z.object({ drafts: z.number(), skipped: z.number() })
const commentsResult = z.object({ comments: z.number() })
const matchResult = z.object({ replies: z.number() })

/** What a finished job's action returned, in the shape its kind returns; null while it is not done, or when it returned something else. */
function resultOf<T>(schema: z.ZodType<T>, job: Doc<'jobs'>): T | null {
  if (job.status !== 'done') return null
  const parsed = schema.safeParse(job.result)
  return parsed.success ? parsed.data : null
}

export async function activityView(ctx: Reader, args: { since: number; now: number }) {
  const accounts = await ctx.db.query('accounts').collect()
  const byId = new Map(accounts.map((account) => [account._id, account]))
  const jobs = await jobsSince(ctx, accounts, args.since)
  const session = await sessionStatus(ctx, args.now)
  const extension = await extensionStatus(ctx)
  const now = [
    ...(await runningJobs(ctx, byId, { needed: providersMode() === 'real', listening: session.listening }, args.now)),
    ...(await extensionWork(ctx, byId, extension.lastClaimAt, args.now)),
    ...(await sessionWork(ctx, session.listening, args.now)),
  ]
  const lines = [
    ...(await sweepLines(ctx, jobs.listen, byId)),
    ...sessionWaitLine(Object.values(jobs).flat(), session.listening),
    ...writeLines(jobs.write_replies, byId),
    ...commentLines(jobs.poll_comments, byId),
    ...matchLines(jobs.match, byId),
    ...(await competitorLines(ctx, args.since)),
  ].sort((a, b) => b.at - a.at)
  return {
    state: activityState(now),
    now,
    next: await nextLines(ctx, accounts, jobs, args.now),
    lines,
    totals: totalsOf(jobs),
  }
}

type JobsByKind = Record<JobKind, Doc<'jobs'>[]>

/** Every account's jobs since `since`, oldest first, by kind; read per account and kind through the index, never the whole table. */
async function jobsSince(ctx: Reader, accounts: Doc<'accounts'>[], since: number): Promise<JobsByKind> {
  const byKind: JobsByKind = { listen: [], write_replies: [], poll_comments: [], match: [] }
  for (const account of accounts) {
    for (const kind of Object.keys(byKind) as JobKind[]) {
      const jobs = await ctx.db
        .query('jobs')
        .withIndex('by_account_kind', (q) => q.eq('accountId', account._id).eq('kind', kind).gte('_creationTime', since))
        .collect()
      byKind[kind].push(...jobs)
    }
  }
  return byKind
}

function finishedAt(job: Doc<'jobs'>): number {
  return job.finishedAt ?? job.createdAt
}

/** One account's finished jobs, in runs: each run is the jobs that finished within RUN_GAP_MS of the one before. */
function runsOf(jobs: Doc<'jobs'>[]): Doc<'jobs'>[][] {
  const finished = jobs.filter((job) => job.status === 'done' || job.status === 'failed').sort((a, b) => finishedAt(a) - finishedAt(b))
  const runs: Doc<'jobs'>[][] = []
  for (const job of finished) {
    const last = runs.at(-1)
    const previous = last?.at(-1)
    if (
      last !== undefined &&
      previous !== undefined &&
      job.accountId === previous.accountId &&
      finishedAt(job) - finishedAt(previous) <= RUN_GAP_MS
    )
      last.push(job)
    else runs.push([job])
  }
  return runs
}

/** Items by a key, in the order they came. */
function groupBy<K, T>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>()
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item])
  return groups
}

/** The jobs of each account, with whose they are. */
function byAccount(jobs: Doc<'jobs'>[]): { accountId: Id<'accounts'>; jobs: Doc<'jobs'>[] }[] {
  return [...groupBy(jobs, (job) => job.accountId).entries()].map(([accountId, ofAccount]) => ({ accountId, jobs: ofAccount }))
}

/** Whose work a line is, in words; an account deleted since is named so. */
function whoOf(account: Doc<'accounts'> | undefined): string {
  return account === undefined ? 'a deleted account' : accountInWords(account)
}

/** A job that failed for a reason of its own; a failure for want of a session is the session's line. */
function ownFailure(job: Doc<'jobs'>): boolean {
  return job.status === 'failed' && !waitedForSession(job)
}

/**
 * What one sweep of an account came to: it read no place and failed; it read
 * no place and said why it did not look; or the places and threads it read,
 * whom it kept and where, and what failed.
 */
type Sweep = { key: string; at: number } & (
  | { kind: 'failed'; failures: Doc<'jobs'>[] }
  | { kind: 'skipped'; reason: string }
  | {
      kind: 'read'
      times: number
      places: number
      read: number
      kept: number
      switchers: number
      keptIn: string[]
      failures: Doc<'jobs'>[]
    }
)

type ReadSweep = Extract<Sweep, { kind: 'read' }>

/**
 * A line per sweep of an account: how many places it read, the threads it
 * read, and whom it kept, with the places it kept them in by name. Sweeps in
 * a row that kept nobody and failed nowhere are one line, so an hourly read
 * of quiet places does not bury the one that kept someone. A sweep whose
 * every place waited for the session is left to `sessionWaitLine`.
 */
async function sweepLines(ctx: Reader, jobs: Doc<'jobs'>[], byId: Map<Id<'accounts'>, Doc<'accounts'>>): Promise<ActivityLine[]> {
  const lines: ActivityLine[] = []
  for (const group of byAccount(jobs)) {
    const sweeps: Sweep[] = []
    for (const run of runsOf(group.jobs)) {
      const sweep = await sweepOfRun(ctx, run, byId)
      if (sweep === null) continue
      const previous = sweeps.at(-1)
      if (previous !== undefined && quiet(previous) && quiet(sweep)) sweeps[sweeps.length - 1] = merged(previous, sweep)
      else sweeps.push(sweep)
    }
    lines.push(...sweeps.map((sweep) => sweepLine(sweep, whoOf(byId.get(group.accountId)))))
  }
  return lines
}

async function sweepOfRun(ctx: Reader, run: Doc<'jobs'>[], byId: Map<Id<'accounts'>, Doc<'accounts'>>): Promise<Sweep | null> {
  const first = run[0]
  const last = run.at(-1)
  if (first === undefined || last === undefined) return null
  const key = `listen-${first._id}`
  const at = finishedAt(last)
  const read = run.flatMap((job) => {
    const sweep = sweepOf(job)
    return sweep === null ? [] : [{ job, sweep }]
  })
  const failures = run.filter(ownFailure)
  if (read.length === 0 && failures.length > 0) return { key, at, kind: 'failed', failures }
  if (read.length === 0) {
    const [reason] = run.flatMap((job) => resultOf(sweepResult, job)?.skipped ?? [])
    return reason === undefined ? null : { key, at, kind: 'skipped', reason }
  }
  return {
    key,
    at,
    kind: 'read',
    times: 1,
    places: read.length,
    read: read.reduce((sum, { sweep }) => sum + sweep.read, 0),
    kept: read.reduce((sum, { sweep }) => sum + sweep.kept, 0),
    switchers: read.reduce((sum, { sweep }) => sum + sweep.switchers, 0),
    keptIn: await placesOf(
      ctx,
      read.filter(({ sweep }) => sweep.kept + sweep.switchers > 0).map(({ job }) => job),
      byId
    ),
    failures,
  }
}

function quiet(sweep: Sweep): sweep is ReadSweep {
  return sweep.kind === 'read' && sweep.kept + sweep.switchers === 0 && sweep.failures.length === 0
}

function merged(older: ReadSweep, newer: ReadSweep): ReadSweep {
  return {
    ...newer,
    times: older.times + newer.times,
    places: older.places + newer.places,
    read: older.read + newer.read,
  }
}

function sweepLine(sweep: Sweep, who: string): ActivityLine {
  const { key, at } = sweep
  if (sweep.kind === 'failed')
    return { key, at, tone: 'failed', parts: [{ text: `Looking for ${who} failed` }], note: failureNote(sweep.failures) }
  if (sweep.kind === 'skipped') return { key, at, tone: 'done', parts: [{ text: `Did not look for ${who}: ${sweep.reason}` }], note: null }
  const { failures } = sweep
  const note = failures.length > 0 ? failureNote(failures) : null
  const looked = sweep.times === 1 ? `Looked for ${who}` : `Looked for ${who} ${sweep.times} times`
  const parts: ActivityPart[] = [
    {
      text: `${looked} in ${sweep.places} ${plural(sweep.places, 'place', 'places')}: read ${sweep.read} ${plural(sweep.read, 'thread', 'threads')}, `,
    },
    sweep.kept > 0
      ? { text: `kept ${sweep.kept}${sweep.keptIn.length > 0 ? ` in ${sweep.keptIn.join(', ')}` : ''}`, strong: true }
      : { text: 'kept 0' },
  ]
  if (sweep.switchers > 0)
    parts.push({ text: ', ' }, { text: `${sweep.switchers} ${plural(sweep.switchers, 'switcher', 'switchers')}`, strong: true })
  const tone = failures.length > 0 ? 'failed' : sweep.kept + sweep.switchers > 0 ? 'kept' : 'done'
  return { key, at, tone, parts, note }
}

/** The failures of a run in a few words: the newest error, and how many more failed. */
function failureNote(failures: Doc<'jobs'>[]): string {
  const newest = failures.at(-1)?.error ?? 'It failed with no error.'
  return failures.length === 1 ? newest : `${failures.length} places failed. ${newest}`
}

/**
 * The places a sweep's jobs read, by name: the subreddit or the search the
 * extension read for it, or the forum. A request is forgotten after two
 * weeks; one that is gone names nothing.
 */
async function placesOf(ctx: Reader, jobs: Doc<'jobs'>[], byId: Map<Id<'accounts'>, Doc<'accounts'>>): Promise<string[]> {
  const names: string[] = []
  for (const job of jobs) {
    const account = byId.get(job.accountId)
    if (account === undefined) continue
    if (job.requestId === undefined) {
      names.push(placeLabel(placeOf(account)))
      continue
    }
    const request = await ctx.db.get(job.requestId)
    if (request !== null) names.push(askPlace(request.ask, account))
  }
  return [...new Set(names)]
}

function askPlace(ask: Doc<'requests'>['ask'], account: Doc<'accounts'>): string {
  if (ask.kind === 'read_subreddit' || ask.kind === 'read_comments' || ask.kind === 'post_reply')
    return communityLabel(account.platform, ask.subreddit)
  if (ask.kind === 'search_reddit') return 'Reddit search'
  if (ask.kind === 'search_x') return 'X search'
  if (ask.kind === 'search_linkedin') return 'LinkedIn search'
  if (ask.kind === 'read_threads') return 'threads that rank on Google'
  return 'Google search'
}

/**
 * Every job that waited for a Claude session and did nothing, as one line:
 * hours of a closed session are one thing to do, not a failure per place;
 * amber with what to do while no session listens.
 */
function sessionWaitLine(jobs: Doc<'jobs'>[], listening: boolean): ActivityLine[] {
  const waited = jobs.filter(waitedForSession).sort((a, b) => finishedAt(a) - finishedAt(b))
  const first = waited[0]
  const last = waited.at(-1)
  if (first === undefined || last === undefined) return []
  return [
    {
      key: `session-${first._id}`,
      at: finishedAt(last),
      // Once a session listens again, the hours it was away are only what happened.
      tone: listening ? 'done' : 'waits',
      parts: [{ text: `${waited.length} ${plural(waited.length, 'job', 'jobs')} waited for Claude Code and did nothing` }],
      note: listening ? null : (last.error ?? null),
    },
  ]
}

/** A line per writer run that wrote or let go of a draft, and per failure. */
function writeLines(jobs: Doc<'jobs'>[], byId: Map<Id<'accounts'>, Doc<'accounts'>>): ActivityLine[] {
  return jobs.flatMap((job): ActivityLine[] => {
    const who = whoOf(byId.get(job.accountId))
    if (ownFailure(job)) return [failedLine(job, `Writing replies for ${who} failed`)]
    const written = resultOf(writeResult, job)
    if (written === null) return []
    const { drafts, skipped } = written
    if (drafts + skipped === 0) return []
    const parts: ActivityPart[] = [
      { text: `Wrote ${drafts} reply ${plural(drafts, 'draft', 'drafts')} for ${who}`, ...(drafts > 0 ? { strong: true as const } : {}) },
    ]
    if (skipped > 0) parts.push({ text: `; the judge let go of ${skipped}` })
    return [{ key: `write-${job._id}`, at: finishedAt(job), tone: drafts > 0 ? 'kept' : 'done', parts, note: null }]
  })
}

/**
 * The comments under an account's posts, read every ten minutes on a forum
 * and every three hours on Reddit: one line per account, at its newest read,
 * so the rhythm does not bury the rest; a failure stands on its own.
 */
function commentLines(jobs: Doc<'jobs'>[], byId: Map<Id<'accounts'>, Doc<'accounts'>>): ActivityLine[] {
  return byAccount(jobs).flatMap((group): ActivityLine[] => {
    const done = group.jobs.filter((job) => job.status === 'done').sort((a, b) => finishedAt(a) - finishedAt(b))
    const newest = done.at(-1)
    const who = whoOf(byId.get(group.accountId))
    const failed = group.jobs.filter(ownFailure).map((job) => failedLine(job, `Reading the comments under ${who}'s posts failed`))
    if (newest === undefined) return failed
    const comments = done.reduce((sum, job) => sum + (resultOf(commentsResult, job)?.comments ?? 0), 0)
    const times = done.length
    const read: ActivityLine = {
      key: `comments-${newest._id}`,
      at: finishedAt(newest),
      tone: 'done',
      parts: [
        { text: `Read the comments under ${who}'s posts ${times} ${plural(times, 'time', 'times')}: ` },
        comments > 0 ? { text: `${comments} ${plural(comments, 'comment', 'comments')}`, strong: true } : { text: 'no comment' },
      ],
      note: null,
    }
    return [read, ...failed]
  })
}

/** A line per match that found one of the operator's posts came from a draft, and per failure; a match that found nothing says nothing. */
function matchLines(jobs: Doc<'jobs'>[], byId: Map<Id<'accounts'>, Doc<'accounts'>>): ActivityLine[] {
  return jobs.flatMap((job): ActivityLine[] => {
    const who = whoOf(byId.get(job.accountId))
    if (ownFailure(job)) return [failedLine(job, `Finding what ${who} posted failed`)]
    const replies = resultOf(matchResult, job)?.replies ?? 0
    if (replies === 0) return []
    return [
      {
        key: `match-${job._id}`,
        at: finishedAt(job),
        tone: 'kept',
        parts: [
          { text: `Found ${replies} ${plural(replies, 'reply', 'replies')} ${who} posted`, strong: true },
          { text: ' and matched each to its draft' },
        ],
        note: null,
      },
    ]
  })
}

function failedLine(job: Doc<'jobs'>, text: string): ActivityLine {
  return { key: `failed-${job._id}`, at: finishedAt(job), tone: 'failed', parts: [{ text }], note: job.error ?? null }
}

/** Each competitor community's last pass, when it ran since `since`: what it read and the switchers it kept, or why it failed. */
async function competitorLines(ctx: Reader, since: number): Promise<ActivityLine[]> {
  const communities = await ctx.db.query('competitorCommunities').collect()
  return communities.flatMap((community): ActivityLine[] => {
    const pass = community.lastPass
    if (!community.enabled || pass === undefined || pass.at < since) return []
    const name = COMPETITOR_COMMUNITIES[community.site].name
    const key = `community-${community._id}`
    if (pass.kind === 'failed') {
      const tone = failedForNoSession(pass.error) ? 'waits' : 'failed'
      return [{ key, at: pass.at, tone, parts: [{ text: `Reading ${name} failed` }], note: pass.error }]
    }
    const parts: ActivityPart[] = [
      { text: `Read ${pass.read} ${plural(pass.read, 'question', 'questions')} on ${name}, ` },
      pass.kept > 0 ? { text: `${pass.kept} ${plural(pass.kept, 'switcher', 'switchers')}`, strong: true } : { text: 'no switcher' },
    ]
    return [{ key, at: pass.at, tone: pass.kept > 0 ? 'kept' : 'done', parts, note: null }]
  })
}

const RUNNING_WORDS: Record<JobKind, (who: string, count: number, heard: boolean) => string> = {
  listen: (who, count, heard) => {
    if (!heard) return `Looking for threads for ${who}`
    return count === 1 ? `Reading what the extension found for ${who}` : `Reading what the extension found in ${count} places for ${who}`
  },
  write_replies: (who) => `Writing replies for ${who}`,
  poll_comments: (who) => `Reading the comments under ${who}'s posts`,
  match: (who) => `Finding what ${who} posted`,
}

/** The kinds that ask Claude Code on their way: while no session listens, they wait for one, however long they have run. */
const ASKS_THE_SESSION: Record<JobKind, boolean> = { listen: true, write_replies: true, poll_comments: true, match: false }

/**
 * The jobs running now, one line per account and kind, but not one its
 * action outlived: the upkeep fails it soon. While the session is needed and
 * none listens, a job that asks it waits on the operator, not at work.
 */
async function runningJobs(
  ctx: Reader,
  byId: Map<Id<'accounts'>, Doc<'accounts'>>,
  session: { needed: boolean; listening: boolean },
  now: number
): Promise<NowLine[]> {
  const running = await ctx.db
    .query('jobs')
    .withIndex('by_status', (q) => q.eq('status', 'running'))
    .collect()
  const alive = running.filter((job) => now - (job.startedAt ?? job.createdAt) <= ACTION_LIMIT_MS)
  const groups = groupBy(alive, (job) => `${job.accountId}-${job.kind}-${job.requestId === undefined ? 'own' : 'heard'}`)
  return [...groups.entries()].flatMap(([key, jobs]): NowLine[] => {
    const [first] = jobs
    if (first === undefined) return []
    const text = RUNNING_WORDS[first.kind](whoOf(byId.get(first.accountId)), jobs.length, first.requestId !== undefined)
    const waits = session.needed && !session.listening && ASKS_THE_SESSION[first.kind]
    return [
      {
        key: `job-${key}`,
        since: Math.min(...jobs.map((job) => job.startedAt ?? job.createdAt)),
        tone: waits ? 'held' : 'working',
        text,
      },
    ]
  })
}

function askWords(ask: Doc<'requests'>['ask'], account: Doc<'accounts'> | undefined): string {
  if (ask.kind === 'search_google') return `The extension is searching Google for ${ask.for === 'prospects' ? 'prospects' : 'backlinks'}`
  if (ask.kind === 'read_ai_overview') return 'The extension is reading Google’s AI answers'
  const who = whoOf(account)
  const where = account === undefined ? '' : askPlace(ask, account)
  if (ask.kind === 'read_subreddit') return `The extension is reading ${where} for ${who}`
  if (ask.kind === 'search_reddit') return `The extension is searching Reddit for ${who}`
  if (ask.kind === 'search_x') return `The extension is searching X for ${who}`
  if (ask.kind === 'search_linkedin') return `The extension is searching LinkedIn for ${who}`
  if (ask.kind === 'read_comments') return `The extension is reading the comments under ${who}'s reply in ${where}`
  if (ask.kind === 'read_threads') return `The extension is reading threads that rank on Google for ${who}`
  return `The extension is posting ${who}'s reply in ${where}`
}

/** What waits in a queue, as one line after what the extension or the session holds: at work while it is there, else the operator's to do. */
function withQueue(
  holding: NowLine[],
  queued: { createdAt: number }[],
  queue: { key: string; noun: readonly [string, string]; by: string; present: boolean; todo: string }
): NowLine[] {
  const oldest = queued[0]
  if (oldest === undefined) return holding
  const count = `${queued.length} ${plural(queued.length, ...queue.noun)}`
  const text = queue.present
    ? `${count} queued for ${queue.by}`
    : `${count} ${plural(queued.length, 'waits', 'wait')} for ${queue.by}: ${queue.todo}`
  return [...holding, { key: queue.key, since: oldest.createdAt, tone: queue.present ? 'working' : 'waits', text }]
}

/**
 * What the extension holds now (a claim not yet taken back), and what waits
 * for it: as work while it asks for more, as the operator's to do once it
 * went quiet (Chrome closed, or the extension not connected).
 */
async function extensionWork(
  ctx: Reader,
  byId: Map<Id<'accounts'>, Doc<'accounts'>>,
  lastClaimAt: number | null,
  now: number
): Promise<NowLine[]> {
  const claimed = await ctx.db
    .query('requests')
    .withIndex('by_status', (q) => q.eq('status.kind', 'claimed'))
    .collect()
  const holding = claimed.flatMap(({ _id, status, ask, accountId }): NowLine[] =>
    status.kind === 'claimed' && now - status.at <= REQUEST_CLAIM_MS
      ? [
          {
            key: `request-${_id}`,
            since: status.at,
            tone: 'working',
            text: askWords(ask, accountId === undefined ? undefined : byId.get(accountId)),
          },
        ]
      : []
  )
  const queued = await ctx.db
    .query('requests')
    .withIndex('by_status', (q) => q.eq('status.kind', 'queued'))
    .collect()
  return withQueue(holding, queued, {
    key: 'extension-queue',
    noun: ['request', 'requests'],
    by: 'the extension',
    present: extensionSeen(lastClaimAt, now),
    todo: "open Chrome with Stepradar's extension",
  })
}

/** What Claude Code answers now (an ask it claimed, not yet taken back), and the asks that wait for it. */
async function sessionWork(ctx: Reader, listening: boolean, now: number): Promise<NowLine[]> {
  const claimed = await ctx.db
    .query('modelRequests')
    .withIndex('by_status', (q) => q.eq('status.kind', 'claimed'))
    .collect()
  const answering = claimed.flatMap(({ _id, status, purpose }): NowLine[] =>
    status.kind === 'claimed' && now - status.at <= ASK_CLAIM_MS
      ? [{ key: `ask-${_id}`, since: status.at, tone: 'working', text: `Claude Code is asked to ${purpose}` }]
      : []
  )
  const queued = await ctx.db
    .query('modelRequests')
    .withIndex('by_status', (q) => q.eq('status.kind', 'queued'))
    .collect()
  return withQueue(answering, queued, {
    key: 'session-queue',
    noun: ['ask', 'asks'],
    by: 'Claude Code',
    present: listening,
    todo: `run ${LISTEN_COMMAND}`,
  })
}

function activityState(now: NowLine[]): ActivityState {
  if (now.some((line) => line.tone !== 'working')) return 'waits'
  return now.length > 0 ? 'working' : 'idle'
}

/**
 * When a cron runs next. Its own runs carry no mark, and Listen now and Retry
 * start runs between them, so its minute past the hour is the one most runs
 * started at, and the next run is one rhythm after the newest run on that
 * minute; past that, it is due.
 */
function nextByRhythm(starts: number[], every: number, now: number): NextWhen {
  const words = everyWords(every)
  const minuteOf = (at: number) => Math.floor((at % HOUR_MS) / 60_000)
  const counts = new Map<number, number>()
  for (const start of starts) counts.set(minuteOf(start), (counts.get(minuteOf(start)) ?? 0) + 1)
  const best = [...counts.entries()].reduce<[number, number] | null>(
    (top, entry) => (top === null || entry[1] > top[1] ? entry : top),
    null
  )
  if (best === null) return { kind: 'every', words }
  const [minute] = best
  // A run the extension answered starts a minute or so after the cron, so a neighbouring minute is on the rhythm too.
  const base = Math.max(...starts.filter((start) => Math.abs(minuteOf(start) - minute) <= 1))
  return whenAt(base - (base % HOUR_MS) + minute * 60_000 + every, now)
}

/** A run that comes at `at`: then, or due once that time passed by more than a minute. */
function whenAt(at: number, now: number): NextWhen {
  return at < now - 60_000 ? { kind: 'due' } : { kind: 'at', at }
}

/** A weekly pass's next run (core `nextPass`, `nextAiAnswerPass`): at its time while that is ahead, else due. */
function passWhen(next: { kind: 'at'; at: number } | { kind: 'search' | 'read_again' | 'ask' }, now: number): NextWhen {
  return next.kind === 'at' && next.at > now ? { kind: 'at', at: next.at } : { kind: 'due' }
}

/** The first job of each run: when the cron, Listen now or a Retry started it. */
function runStarts(jobs: Doc<'jobs'>[]): number[] {
  return byAccount(jobs)
    .flatMap((group) => runsOf(group.jobs))
    .flatMap((run) => (run[0] === undefined ? [] : [run[0].createdAt]))
}

/** What runs next, only where it has work: accounts that listen, replies whose comments it reads, competitor communities turned on, backlink searches saved. */
async function nextLines(ctx: Reader, accounts: Doc<'accounts'>[], jobs: JobsByKind, now: number): Promise<NextLine[]> {
  const active = accounts.filter((account) => !account.paused)
  const lines: NextLine[] = []
  const listening = active.filter(listens)
  const [only] = listening
  if (only !== undefined)
    lines.push({
      key: 'listen',
      text: `Look again for ${listening.length === 1 ? accountInWords(only) : `all ${listening.length} accounts`}`,
      when: nextByRhythm(runStarts(jobs.listen), LISTEN_EVERY_MS, now),
    })
  const withComments: Doc<'accounts'>[] = []
  for (const account of active) {
    if ((account.platform === 'reddit' && readsThroughExtension(account)) || platformReader(placeOf(account)).comments)
      if ((await commentTargets(ctx, account._id, now)).length > 0) withComments.push(account)
  }
  const onReddit = withComments.filter((account) => account.platform === 'reddit' && readsThroughExtension(account))
  if (onReddit.length > 0)
    lines.push({
      key: 'reddit-comments',
      text: 'Read the comments under the Reddit replies',
      when: nextByRhythm(runStarts(jobs.poll_comments.filter((job) => job.requestId !== undefined)), REDDIT_COMMENTS_EVERY_MS, now),
    })
  if (withComments.length > onReddit.length)
    lines.push({
      key: 'forum-comments',
      text: 'Read the comments under the forum posts',
      when: { kind: 'every', words: everyWords(rhythmMs(RHYTHMS.comments)) },
    })
  const communities = await ctx.db.query('competitorCommunities').collect()
  for (const community of communities) {
    if (!community.enabled) continue
    const name = COMPETITOR_COMMUNITIES[community.site].name
    lines.push({
      key: `community-${community._id}`,
      text: `Read ${name} for switchers`,
      when:
        community.lastPass === undefined
          ? { kind: 'every', words: everyWords(COMPETITORS_EVERY_MS) }
          : whenAt(community.lastPass.at + COMPETITORS_EVERY_MS, now),
    })
  }
  const workspace = await ctx.db.query('workspaces').first()
  if (workspace !== null && (workspace.backlinkSearches ?? []).length > 0) {
    const when = passWhen(nextPass(await passView(ctx, workspace, now), now), now)
    lines.push({ key: 'backlinks', text: 'Search Google for backlinks', when })
  }
  if (workspace !== null && (workspace.aiQuestions ?? []).length > 0) {
    const when = passWhen(nextAiAnswerPass(await aiAnswerPassView(ctx, workspace, now), now), now)
    lines.push({ key: 'ai-answers', text: 'Read Google’s AI answers', when })
  }
  return lines
}

/** What the day's sweeps read and kept, and the drafts the writer wrote: the footer's one line. */
function totalsOf(jobs: JobsByKind): { read: number; kept: number; drafts: number } {
  let read = 0
  let kept = 0
  for (const job of jobs.listen) {
    const sweep = sweepOf(job)
    if (sweep === null) continue
    read += sweep.read
    kept += sweep.kept + sweep.switchers
  }
  const drafts = jobs.write_replies.reduce((sum, job) => sum + (resultOf(writeResult, job)?.drafts ?? 0), 0)
  return { read, kept, drafts }
}
