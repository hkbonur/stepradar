import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

/**
 * The account's clock. Everything here fans out per active account through
 * internal/schedule.ts, so a paused account is skipped at the source.
 */
const crons = cronJobs()

// Listen every hour; the writer drafts within the day's reply budget.
crons.interval('listen for threads to answer', { hours: 1 }, internal.internal.schedule.listen, {})
// Once a day: rankings barely move in an hour, and each query costs the operator a search (ADR 0008).
crons.daily('search the web for threads to answer', { hourUTC: 6, minuteUTC: 20 }, internal.internal.schedule.webSearch, {})
// Find what the operator posted soon after they post it, so the comments under it are read from the start.
crons.interval('find what was posted', { minutes: 10 }, internal.internal.schedule.match, {})
// Read the comments under what went out and the mentions, so a comment is answered and notified within ten minutes.
crons.interval('read comments and mentions', { minutes: 10 }, internal.internal.schedule.pollComments, {})
// Push what is due: each notification is scheduled for its time, and this sweeps up any a failed run left queued.
crons.interval('push due notifications', { minutes: 10 }, internal.internal.push.sendDue, {})
// Every hour, for the accounts whose local morning it is (core/notifications.ts, DIGEST_HOUR).
crons.hourly('morning digest', { minuteUTC: 0 }, internal.internal.notifications.morningDigest, {})

export default crons
