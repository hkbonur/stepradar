# ADR 0012: A brief and a chat on each draft

**Status**: accepted, 2026-11-24. Amends ADR 0008, decision 4 ("the chat goes"), and PRODUCT.md's "no chat".

## Context

ADR 0008 took the chat out. That chat lived beside the agents: the operator's messages became directives the writer kept, and it planned posts and strategy. None of it found a customer or wrote a better reply, so it went with the posts, and the operator's rules and facts took its place.

On 2026-11-24, reading a reply draft in the studio, the operator asked for the opposite of that chat: to talk with Claude about this one draft before posting. Should it name the product here? Is it within the subreddit's rules? What does the post ask, what do the comments already say, which of a few alternatives is best, and should they post, ask a question first or skip? They chose to build a read-only brief first, then the chat.

Two facts shaped it. The extension already reads a Reddit post's first 15 comments, but only the classifier saw them: the writer was told it had not been shown what others answered. And the session answers asks while it listens, so an ask the operator makes can wait for it the same way the writer's do.

## Decision

1. **A reply keeps the discussion it was written against** (CONTEXT.md, Discussion): the comments read with a Reddit post when it was heard, or what a forum's reader read just before writing, cut to 15 posts of 1500 characters. The writer reads them on Reddit too. Absent means not read, and empty means nobody had answered.
2. **A brief on every draft to a found thread** (CONTEXT.md, Brief): one ask of the session, made by the writer right after the judge passes the draft, while its run has three minutes of its asks' time left, or by the operator from the open item (Brief me, Brief again). It reads what the writer reads, the draft as the editor holds it, and whether the sponsor may be named here (the community's rules and the dial, in words). It answers a summary, what the comments say, what the rules allow, a call (post, post without naming the sponsor, ask a question first, skip) with why, two or three alternative replies with the recommended one, and two to four lines to mind before posting. The alternatives are checked like a draft: asked for again once on a broken rule or a tell, and kept with their problems if a rule is still broken, so they cannot be used.
3. **A draft chat, narrowly** (CONTEXT.md, Draft chat): per reply draft that waits, to improve it or to question it. Each operator message is one ask with the thread, its comments and rules, the brief, the draft as the editor holds it and the turns before. Claude answers, may ask questions back and may propose a revised draft, checked as above. One message waits at a time per draft. It keeps no directives, plans nothing and reaches no other draft; the writer never reads it.
4. **Nothing changes the draft by itself.** A variant or a revised draft goes into the editor only when the operator presses Use this, and posting stays the operator's Submit or their own hand (ADR 0009).
5. **Both run in the background** off a mutation that schedules an action, never as a job: a job works for an account's agents and fails as a red blocker, while a brief or a chat answer is the operator's own ask and fails in place. An ask counts as in flight for ten minutes, the longest its action runs, after which the operator may ask again.

## Consequences

- PRODUCT.md's "no chat" now reads "no chat beyond the one on a draft". The chat ADR 0008 removed stays removed.
- A brief costs one more ask of the session per draft. The writer drafts one reply a run on the session, so the brief rarely misses its time; when it does, the open item offers Brief me.
- A comment's drafted answer gets no brief and no chat yet: its open item shows the comment and the answer only.
- The fields are optional and the turns are a new table (`draftChatTurns`), so the operator's live drafts need no migration; they have no discussion or brief until briefed, and their brief then says the comments were not read.
- The plugin's `reply` tool shows the brief's call. No protocol bump: the extension's and the plugin's calls are unchanged.
