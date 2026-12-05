/** What went wrong, in the words the options page shows: an error's message, or whatever else was thrown. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
