import type { GenericDatabaseWriter, GenericDataModel } from 'convex/server'
import { v, type Value } from 'convex/values'
import { internalMutation } from '../_generated/server'

/**
 * One-off: clears the two fields the schema no longer has from the
 * operator's live rows, run once with the schema's validation off, then
 * removed (as ADR 0010's migration was): a workspace's `name`, a copy of its
 * sponsor's that only the seed read, and a dropped thread's `origin`, only
 * ever `search`. The rows it reads still carry them, so it reads them untyped.
 */

type Row = Record<string, Value> & { _id: string; _creationTime: number }

/** The fields of a row as a replacement takes them, without the ones named. */
function without(row: Row, fields: string[]): Record<string, Value> {
  const next: Record<string, Value> = { ...row }
  for (const field of ['_id', '_creationTime', ...fields]) delete next[field]
  return next
}

/** The tables and the field each loses. */
const LEFTOVERS = [
  { table: 'workspaces', field: 'name' },
  { table: 'droppedThreads', field: 'origin' },
] as const

export const clearLeftovers = internalMutation({
  args: { dryRun: v.boolean() },
  handler: async (ctx, args) => {
    // The old rows fit no generated type: this mutation is the boundary between the two schemas.
    const db = ctx.db as unknown as GenericDatabaseWriter<GenericDataModel>
    const cleared: Record<string, number> = {}
    for (const { table, field } of LEFTOVERS) {
      const what = `${table}.${field} cleared`
      cleared[what] = 0
      for (const row of (await db.query(table).collect()) as Row[]) {
        if (!(field in row)) continue
        cleared[what] += 1
        if (!args.dryRun) await db.replace(row._id as never, without(row, [field]))
      }
    }
    return { dryRun: args.dryRun, cleared }
  },
})
