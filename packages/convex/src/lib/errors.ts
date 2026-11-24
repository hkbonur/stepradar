import { ConvexError } from 'convex/values'

/**
 * A rule the operator ran into, in words the studio shows as they are.
 * Convex replaces the message of a plain Error with "Server Error" for
 * clients in production and wraps it in a request id and stack in
 * development, so every refusal the operator should read is thrown through
 * here. A bug (a missing row, a broken invariant) stays a plain Error.
 */
export function refusal(message: string): ConvexError<string> {
  return new ConvexError(message)
}

/**
 * What a failed run says: a refusal's own words, which an action called
 * from another wraps in "Uncaught ConvexError" and its stack, and that it is
 * one, so the inbox shows it as a blocker; any other error's message as it
 * is, since that is a bug the operator reads raw.
 */
export function failureOf(error: unknown): { error: string; refused: boolean } {
  if (error instanceof ConvexError && typeof error.data === 'string') return { error: error.data, refused: true }
  return { error: error instanceof Error ? error.message : String(error), refused: false }
}
