import { action, query } from '../_generated/server'
import { internal } from '../_generated/api'
import { extensionStatus, newToken, tokenHash, type ExtensionStatus } from '../core/extension'

/**
 * Makes the token the operator pastes into the extension, in place of the
 * last one. Returned this once: the backend keeps only its hash.
 */
export const createToken = action({
  args: {},
  handler: async (ctx): Promise<string> => {
    const token = newToken()
    await ctx.runMutation(internal.internal.extension.storeTokenHash, { hash: await tokenHash(token) })
    return token
  },
})

/** What the Providers page says of the extension: whether a token was made, when it last asked for work, and where it calls. */
export const status = query({
  args: {},
  handler: async (ctx): Promise<ExtensionStatus> => extensionStatus(ctx),
})
