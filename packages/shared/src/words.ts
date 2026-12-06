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

/**
 * A fit from 0 to 1 as a line says it, to two places and no further zeros,
 * so one just under a bar (0.55 under 0.6) is not rounded up to it.
 */
export function fitSaid(fit: number): string {
  return String(Math.round(fit * 100) / 100)
}
