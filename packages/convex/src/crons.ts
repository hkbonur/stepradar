import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'

/**
 * The account's clock. Everything here fans out per active account through
 * internal/schedule.ts, so a paused account is skipped at the source.
 */
const crons = cronJobs()

// Listen every hour; the writer drafts within the day's reply budget.
crons.interval('listen for threads to answer', { hours: 1 }, internal.internal.schedule.listen, {})
// Find what the operator posted soon after they post it, so the comments under it are read from the start.
crons.interval('find what was posted', { minutes: 10 }, internal.internal.schedule.match, {})
// Read the comments under what went out and the mentions, so a comment is answered within ten minutes.
crons.interval('read comments and mentions', { minutes: 10 }, internal.internal.schedule.pollComments, {})

export default crons
