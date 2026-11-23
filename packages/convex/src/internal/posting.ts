import { internalMutation } from '../_generated/server'

/** Forgets the studio key, for a studio that lost it (a new browser, cleared storage): the next studio to open claims a new one. */
export const resetStudioKey = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    for (const row of await ctx.db.query('studio').collect()) await ctx.db.delete(row._id)
  },
})
