import type { Doc } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'

/**
 * The extension's token (ADR 0009, decision 4): made in the studio, shown to
 * the operator once to paste into the extension, and kept only as its hash.
 * A new token replaces the last, so the extension it was pasted into stops.
 */

type Reader = { db: QueryCtx['db'] }

/** A token's SHA-256, as hex: what is kept and compared. */
export async function tokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** A new token: 32 random bytes, URL-safe. Made in an action, where randomness is not seeded. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

async function extensionOf(ctx: Reader): Promise<Doc<'extension'> | null> {
  return ctx.db.query('extension').first()
}

/** Keeps the new token's hash in place of the last one's. */
export async function replaceTokenHash(ctx: MutationCtx, hash: string, now: number): Promise<void> {
  const existing = await extensionOf(ctx)
  if (existing) await ctx.db.delete(existing._id)
  await ctx.db.insert('extension', { tokenHash: hash, createdAt: now })
}

/** Whether a call carries the token the studio made last. */
export async function holdsToken(ctx: Reader, hash: string): Promise<boolean> {
  return (await extensionOf(ctx))?.tokenHash === hash
}

/** Notes that the extension asked for work, for the studio to say when it last did. */
export async function markClaimed(ctx: MutationCtx, now: number): Promise<void> {
  const existing = await extensionOf(ctx)
  if (existing) await ctx.db.patch(existing._id, { lastClaimAt: now })
}

/** The extension as the Providers page shows it; the token itself never leaves the backend. */
export interface ExtensionStatus {
  tokenMadeAt: number | null
  lastClaimAt: number | null
  /** Where the extension calls: this deployment's HTTP routes. */
  address: string | null
}

export async function extensionStatus(ctx: Reader): Promise<ExtensionStatus> {
  const extension = await extensionOf(ctx)
  return {
    tokenMadeAt: extension?.createdAt ?? null,
    lastClaimAt: extension?.lastClaimAt ?? null,
    address: process.env.CONVEX_SITE_URL ?? null,
  }
}
