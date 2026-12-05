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
// A backlink pass once a week (ADR 0014, decision 2): checked each hour, so it runs a week after the last, by hand or not.
crons.interval('find backlinks', RHYTHMS.backlinks, internal.internal.backlinks.weekly, {})
// A prospect pass reads the segment read longest ago once its week is up (ADR 0020, decision 3), checked each hour,
// never beside the other passes that read Google.
crons.interval('find prospects', RHYTHMS.backlinks, internal.internal.prospects.weekly, {})
// An AI answer pass once a week (ADR 0015, decision 3), checked each hour like the backlink pass, never beside it.
crons.interval('read AI answers', RHYTHMS.backlinks, internal.internal.aiAnswers.weekly, {})
// A contacted backlink's page is read a week after contact, then weekly, for the sponsor's link or name (decision 6).
// Each check reads only the pages due, so every six hours keeps up on a backend that sleeps with the laptop.
crons.interval('check backlinks for the sponsor', RHYTHMS.liveCheck, internal.internal.backlinkLive.checkAll, {})
// A job whose action Convex stopped at its time limit stays running for good, and one whose run never started stays
// queued, unless something fails it.
crons.interval('fail jobs stopped at the time limit or never started', { minutes: 15 }, internal.internal.upkeep.failStuckJobs, {})
// The extension's requests and the session's asks pile up by the hour; once done, nothing reads them after two weeks.
crons.daily('forget old requests', { hourUTC: 3, minuteUTC: 17 }, internal.internal.upkeep.prune, {})

export default crons
