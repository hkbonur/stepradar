/**
 * How often each cron runs (crons.ts), in the shape `crons.interval` takes:
 * one place, so Activity's Next says the same rhythm the crons keep.
 */
export const RHYTHMS = {
  listen: { hours: 1 },
  match: { minutes: 10 },
  comments: { minutes: 10 },
  redditComments: { hours: 3 },
  competitors: { hours: 4 },
  backlinks: { hours: 1 },
  liveCheck: { hours: 6 },
} as const satisfies Record<string, { hours: number } | { minutes: number }>

export function rhythmMs(rhythm: { hours: number } | { minutes: number }): number {
  return 'hours' in rhythm ? rhythm.hours * 3_600_000 : rhythm.minutes * 60_000
}
