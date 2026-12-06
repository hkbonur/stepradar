# ADR 0023: Reddit and forums only

**Status**: accepted, 2026-12-06. Supersedes ADR 0013, except its amendment of 2026-11-29 for Reddit. Restores ADR 0010, decision 1.

## Context

ADR 0013 brought X and LinkedIn back as platforms, searched through the extension and posted by hand. The review in ADR 0018 found that Stepradar kept nothing on either. On 2026-12-06 the operator's own workspace held one Reddit account and three forum accounts, and no account, request or reply on X or LinkedIn. The operator asked for both to be removed, keeping Reddit and forums such as the n8n Community.

## Decision

1. **Reddit and forums are the only platforms.** X and LinkedIn go with their accounts, searches, page readers, link parsers, draft lengths and mock stories.
2. **The extension no longer reaches either site.** Its manifest drops `x.com` and `www.linkedin.com`, and the `search_x` and `search_linkedin` requests are gone.
3. **The protocol stays at 9.** An extension built before this is asked for nothing it does not know, so it keeps working until it is rebuilt.
4. **An account's own searches stay for Reddit** (ADR 0013, amendment of 2026-11-29).
5. **Backlinks and prospects still pass over X and LinkedIn** (ADR 0014, decision 4), now because their pages are people's posts and profiles, not because the listener reads them.

## Consequences

- No migration: no stored row named either platform when the schema dropped them. Another install with an X or LinkedIn account has to delete it before it updates, or the backend refuses the new schema.
- The extension has to be rebuilt and reloaded in Chrome before it gives up its access to the two sites.
- The risk ADR 0013 accepted, that either site restricts the operator's account for automated reading, is gone.
