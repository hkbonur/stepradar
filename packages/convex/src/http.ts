import { EXTENSION_PROTOCOL } from '@stepradar/shared'
import { httpRouter } from 'convex/server'
import { ConvexError } from 'convex/values'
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
 * not), and sends JSON. A refusal is a 409 with its words, for the
 * extension to show; any other failure is a 500.
 */
function extensionRoute(path: string, handle: (ctx: ActionCtx, body: Record<string, unknown>) => Promise<Response>) {
  http.route({
    path,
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
      const body: unknown = await request.json().catch(() => null)
      if (typeof body !== 'object' || body === null) return new Response('The body is not a JSON object.', { status: 400 })
      try {
        return await handle(ctx, body as Record<string, unknown>)
      } catch (error) {
        if (error instanceof ConvexError && typeof error.data === 'string') return new Response(error.data, { status: 409 })
        throw error
      }
    }),
  })
}

extensionRoute('/extension/claim', async (ctx) => {
  const request = await ctx.runMutation(internal.internal.extension.claim, {})
  return Response.json({ request: request && { id: request._id, ask: request.ask } })
})

extensionRoute('/extension/answer', async (ctx, body) => {
  const outcome = await ctx.runMutation(internal.internal.extension.answer, { requestId: String(body.requestId), answer: body.answer })
  if (outcome.kind === 'invalid') return new Response(outcome.error, { status: 400 })
  return new Response(null, { status: 200 })
})

extensionRoute('/extension/fail', async (ctx, body) => {
  await ctx.runMutation(internal.internal.extension.fail, { requestId: String(body.requestId), error: String(body.error) })
  return new Response(null, { status: 200 })
})

export default http
