import type { GenericDatabaseWriter, GenericDataModel } from 'convex/server'
import { v, type Value } from 'convex/values'
import { internalMutation } from '../_generated/server'

/**
 * One-off: brings the operator's live rows to ADR 0010's schema, run once with
 * the schema's validation off, then removed (as slice 42's migration was).
 * The rows it reads are the old schema's, so it reads them untyped.
 */

/** Tables ADR 0010 removed. */
const DROPPED_TABLES = ['notifications', 'pushSubscriptions', 'connections', 'providerKeys', 'checklistItems', 'accountCounts']

type Row = Record<string, Value> & { _id: string; _creationTime: number }

/** The fields of a row as a replacement takes them, without the ones named. */
function without(row: Row, fields: string[]): Record<string, Value> {
  const next: Record<string, Value> = { ...row }
  for (const field of ['_id', '_creationTime', ...fields]) delete next[field]
  return next
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export const simplify = internalMutation({
  args: { dryRun: v.boolean() },
  handler: async (ctx, args) => {
    // The old rows fit no generated type: this mutation is the boundary between the two schemas.
    const db = ctx.db as unknown as GenericDatabaseWriter<GenericDataModel>
    const done: Record<string, number> = {}
    const note = (what: string) => {
      done[what] = (done[what] ?? 0) + 1
    }
    const all = async (table: string) => (await db.query(table).collect()) as Row[]
    const remove = async (what: string, row: Row) => {
      note(what)
      if (!args.dryRun) await db.delete(row._id as never)
    }
    const replace = async (what: string, row: Row, next: Record<string, Value>) => {
      note(what)
      if (!args.dryRun) await db.replace(row._id as never, next)
    }

    for (const table of DROPPED_TABLES) for (const row of await all(table)) await remove(`${table}: deleted`, row)

    const accounts = await all('accounts')
    const gone = accounts.filter((account) => account.platform !== 'reddit' && account.platform !== 'forum')
    if (gone.length > 0) throw new Error(`${gone.length} accounts on a removed platform: delete them first`)

    const timezone = accounts.map((account) => text(account.timezone)).find((zone) => zone !== '') ?? 'Europe/Oslo'
    for (const workspace of await all('workspaces')) {
      await replace('workspaces: timezone set, appUrl/quietHours/languageModel cleared', workspace, {
        ...without(workspace, ['appUrl', 'quietHours', 'languageModel']),
        timezone,
      })
    }

    for (const account of accounts) {
      const audience = text(account.audience)
      const bible = text(account.bible)
      const niche = text(account.niche)
      const tone = text(account.tone).replace(/\.+$/, '')
      await replace('accounts: niche and tone merged, old fields cleared', account, {
        ...without(account, ['name', 'audience', 'bio', 'bible', 'sponsorDial', 'timezone', 'voice']),
        niche: audience === '' ? niche : `${niche}, for ${audience}`,
        tone: bible === '' ? text(account.tone) : `${tone}. ${bible}`,
      })
    }

    for (const item of await all('accountItems')) {
      await replace(
        'accountItems: counts cleared',
        item,
        without(item, ['likes', 'reposts', 'replies', 'engagement', 'isReply', 'lang', 'source', 'importedAt'])
      )
    }

    for (const memory of await all('memories')) {
      if (memory.status === 'retired') await remove('memories: retired deleted', memory)
      else await replace('memories: status cleared', memory, without(memory, ['status', 'retiredAt']))
    }

    for (const dropped of await all('droppedThreads')) {
      if (dropped.origin === 'web') await remove('droppedThreads: web deleted', dropped)
      else await replace('droppedThreads: snippet cleared', dropped, without(dropped, ['snippet']))
    }

    for (const reply of await all('replies')) {
      if (reply.status === 'unread' || ['mention', 'web', 'pasted'].includes(String(reply.origin))) {
        await remove('replies: unread/mention/web/pasted deleted', reply)
        continue
      }
      const posted = reply.posted
      if (typeof posted === 'object' && posted !== null && 'editShare' in posted) {
        const { editShare: _, ...rest } = posted as Record<string, Value>
        await replace('replies: editShare cleared', reply, { ...without(reply, []), posted: rest })
      }
    }

    for (const comment of await all('comments')) {
      if (typeof comment.inReplyTo !== 'string') await remove('comments: mention deleted', comment)
    }

    for (const job of await all('jobs')) {
      if (['import_history', 'learn_voice', 'web_search'].includes(String(job.kind))) await remove('jobs: removed kinds deleted', job)
    }

    for (const request of await all('requests')) {
      const ask = request.ask as { kind?: unknown } | undefined
      if (ask?.kind === 'read_thread') await remove('requests: read_thread deleted', request)
    }

    return { dryRun: args.dryRun, done }
  },
})
