import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'
import { RHYTHMS } from './core/rhythm'

/**
 * The account's clock. The agents' work fans out per active account through
 * internal/schedule.ts, so a paused account is skipped at the source; the
 * upkeep (internal/upkeep.ts) runs across every account.
 */
const crons = cronJobs()

// Listen every hour; the writer drafts within the day's reply budget.
crons.interval('listen for threads to answer', RHYTHMS.listen, internal.internal.schedule.listen, {})
// Find what the operator posted soon after they post it, so the comments under it are read from the start.
crons.interval('find what was posted', RHYTHMS.match, internal.internal.schedule.match, {})
// Read the comments under what went out, so a comment is answered within ten minutes.
crons.interval('read comments', RHYTHMS.comments, internal.internal.schedule.pollComments, {})
// On Reddit the extension reads them in the operator's Chrome, a page per reply, so every three hours; a comment stays
// worth answering for two days (shared REPLY_FRESH_MS).
crons.interval('read comments on Reddit', RHYTHMS.redditComments, internal.internal.schedule.redditComments, {})
// A competitor's own forum, read for switchers only (ADR 0011): a few new questions an hour there, and a pass reads twenty,
// a few seconds apart, so every four hours keeps up without reading like a crawler.
crons.interval('read competitor communities', RHYTHMS.competitors, internal.internal.competitors.readAll, {})
// A job whose action Convex stopped at its time limit stays running for good unless something fails it.
crons.interval('fail jobs stopped at the time limit', { minutes: 15 }, internal.internal.upkeep.failStuckJobs, {})
// The extension's requests and the session's asks pile up by the hour; once done, nothing reads them after two weeks.
crons.daily('forget old requests', { hourUTC: 3, minuteUTC: 17 }, internal.internal.upkeep.prune, {})

export default crons
