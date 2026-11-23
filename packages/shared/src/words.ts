/**
 * The word a count takes, "post" for exactly one and "posts" for any other
 * number, zero included. English only, like the rest of Stepradar; the
 * caller prints the count itself.
 */
export function plural(count: number, one: string, other: string): string {
  return count === 1 ? one : other
}

/** A day in milliseconds, for every window Stepradar counts in days. */
export const DAY_MS = 86_400_000
