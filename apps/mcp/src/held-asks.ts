/**
 * The asks this server claimed for its session, from model_wait to
 * model_answer or model_decline. model_wait hands the session only their
 * ids, and each subagent reads its own ask with model_read: the ask's text
 * never enters the listening session's context, which every later turn reads
 * again.
 */

/**
 * How long an ask may go unread before model_wait names it again. A started
 * subagent reads its ask within 15 seconds, but the session sometimes calls
 * model_wait without starting any, and then sits in that wait while the
 * backend's CLAIM_MS (5 minutes) runs out.
 */
export const READ_GRACE_MS = 30_000

/** `nameAgainAt` is null once a subagent read the ask, or model_wait named it again. */
type Held<Ask> = { ask: Ask; nameAgainAt: number | null }

export function heldAsks<Ask extends { id: string }>() {
  const held = new Map<string, Held<Ask>>()
  /**
   * The asks already answered or declined. A subagent sometimes calls
   * model_answer again after it was taken, now and then with filler for an
   * output: it is told the first call stands, and the backend, which would
   * refuse it and log the refusal, is not asked.
   */
  const settled = new Set<string>()

  return {
    handOver(asks: readonly Ask[], now: number): void {
      for (const ask of asks) held.set(ask.id, { ask, nameAgainAt: now + READ_GRACE_MS })
    },
    /** The ask for the subagent that answers it, or null when this server does not hold it. */
    read(id: string): Ask | null {
      const entry = held.get(id)
      if (entry === undefined) return null
      entry.nameAgainAt = null
      return entry.ask
    },
    /** The asks no subagent read in time. Each is given once per hand over, so a wait never repeats itself. */
    takeUnread(now: number): Ask[] {
      const unread = [...held.values()].filter((entry) => entry.nameAgainAt !== null && entry.nameAgainAt <= now)
      for (const entry of unread) entry.nameAgainAt = null
      return unread.map((entry) => entry.ask)
    },
    settle(id: string): void {
      held.delete(id)
      settled.add(id)
    },
    isSettled(id: string): boolean {
      return settled.has(id)
    },
  }
}

type HeldAsks<Ask extends { id: string }> = ReturnType<typeof heldAsks<Ask>>

/**
 * The asks one wait hands over: the first that came, then any others
 * already waiting, up to `max`. A claim that fails ends the batch rather
 * than the wait: the asks claimed before it are the backend's no longer,
 * so they are handed over all the same, and the next wait meets the
 * failure again.
 */
export async function claimBatch<Ask extends { id: string }>(
  first: Ask,
  claim: () => Promise<Ask | null>,
  held: HeldAsks<Ask>,
  options: { max: number; now: () => number }
): Promise<Ask[]> {
  const asks = [first]
  try {
    while (asks.length < options.max) {
      const ask = await claim()
      if (ask === null) break
      asks.push(ask)
    }
  } catch {
    // The batch ends at the failed claim; the asks claimed before it are handed over below.
  }
  held.handOver(asks, options.now())
  return asks
}
