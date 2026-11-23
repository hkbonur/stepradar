import { EXTENSION_CALLS, EXTENSION_PROTOCOL, fieldsWrong, type ClaimResponse, type ExtensionCall } from '@stepradar/shared'
import { httpRouter } from 'convex/server'
import { ConvexError } from 'convex/values'
import type { z } from 'zod'
import { internal } from './_generated/api'
import { httpAction, type ActionCtx } from './_generated/server'
import { tokenHash } from './core/extension'
import { exchangeCode, redditUsername } from './providers/platforms/reddit/oauth'

const http = httpRouter()

/**
 * Reddit sends the operator back here from its consent page. A state the
 * backend did not hand out, or one past its window, is refused. A declined
 * consent changes nothing; a granted one is exchanged and stored
 * (core/connections.ts), and a failed exchange is stored as the reason. Every
 * known state ends on the account's page in the studio.
 */
http.route({
  path: '/oauth/reddit/callback',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const params = new URL(request.url).searchParams
    const state = params.get('state')
    const pending = state === null ? null : await ctx.runQuery(internal.internal.connections.pendingByState, { state })
    if (pending === null) {
      return new Response('This Reddit connection is unknown or has expired. Start it again from the account in Stepradar.', {
        status: 400,
      })
    }
    const code = params.get('code')
    if (code !== null && params.get('error') === null) {
      try {
        const keys = await ctx.runQuery(internal.internal.keys.stored, {})
        const granted = await exchangeCode(keys, code)
        const username = await redditUsername(keys, granted.accessToken)
        await ctx.runMutation(internal.internal.connections.finish, {
          accountId: pending.accountId,
          refreshToken: granted.refreshToken,
          scopes: granted.scopes,
          username,
        })
      } catch (caught) {
        const error = caught instanceof Error ? caught.message : String(caught)
        await ctx.runMutation(internal.internal.connections.fail, { accountId: pending.accountId, error })
      }
    }
    return Response.redirect(pending.back, 302)
  }),
})

/**
 * A route the extension calls (ADR 0009, decision 4): it speaks the same
 * protocol (426 if not), carries the token the studio made last (401 if
 * not), and sends the body its call takes (shared `EXTENSION_CALLS`; 400
 * naming the fields if not). A refusal is a 409 with its words, for the
 * extension to show; any other failure is a 500.
 */
function extensionRoute<S extends z.ZodType>(
  call: ExtensionCall,
  schema: S,
  handle: (ctx: ActionCtx, body: z.infer<S>) => Promise<Response>
) {
  http.route({
    path: `/extension/${call}`,
    method: 'POST',
    handler: httpAction(async (ctx, request) => {
      const protocol = request.headers.get('X-Stepradar-Protocol')
      if (protocol !== String(EXTENSION_PROTOCOL)) {
        return new Response(
          `Stepradar speaks protocol ${EXTENSION_PROTOCOL} and the extension ${protocol ?? 'none'}: update the one that is older.`,
          { status: 426 }
        )
      }
      const token = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1]
      if (token === undefined || !(await ctx.runQuery(internal.internal.extension.holds, { hash: await tokenHash(token) }))) {
        return new Response('This token is not the one Stepradar made last: copy it again from the studio.', { status: 401 })
      }
      const body = schema.safeParse(await request.json().catch(() => null))
      if (!body.success) return new Response(`The ${call} call is not what the route takes: ${fieldsWrong(body.error)}`, { status: 400 })
      try {
        return await handle(ctx, body.data)
      } catch (error) {
        if (error instanceof ConvexError && typeof error.data === 'string') return new Response(error.data, { status: 409 })
        throw error
      }
    }),
  })
}

extensionRoute('claim', EXTENSION_CALLS.claim, async (ctx) => {
  const request = await ctx.runMutation(internal.internal.extension.claim, {})
  const response: ClaimResponse = { request: request && { id: request._id, ask: request.ask } }
  return Response.json(response)
})

extensionRoute('answer', EXTENSION_CALLS.answer, async (ctx, body) => {
  const outcome = await ctx.runMutation(internal.internal.extension.answer, body)
  if (outcome.kind === 'invalid') return new Response(outcome.error, { status: 400 })
  return new Response(null, { status: 200 })
})

extensionRoute('fail', EXTENSION_CALLS.fail, async (ctx, body) => {
  await ctx.runMutation(internal.internal.extension.fail, body)
  return new Response(null, { status: 200 })
})

export default http
