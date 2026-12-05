# ADR 0009: A local tool on the operator's Claude session, that posts a reply on one click

**Status**: accepted, 2026-11-23. Supersedes ADR 0004's "never posts", "no runner" and "no browser extension in v1", and ADR 0008's Reddit thread that waits for the paste.

## Context

Reddit has never listened. Its API asks for approval of every new OAuth token since November 2025, its public JSON and RSS answer 403 to the backend, and a Reddit thread the web search finds waits for the operator to paste it (ADR 0008). Other tools in this space read and post on Reddit through the operator's own signed-in browser instead.

Every agent calls Claude on the operator's Anthropic key, billed per token, while the operator already pays for a Claude subscription and works in Claude Code. The operator wants Stepradar to run on that session, the way design-in-browser hands comments to it: Stepradar stores the work, and the connected session does it.

The operator also wants Stepradar to become a business that other people use, each listening to their own subreddits and reading their own signals. A hosted Stepradar would have to read Reddit for many customers at once, which is the commercial use Reddit's data terms charge for, and pay for every customer's model calls. Run on each operator's own machine, each one's browser reads only what they listen to, for their own workspace, and each one's Claude session does their own work.

## Decision

1. **Stepradar is a local tool for people who use Claude Code.** Each operator installs it on their own machine; one install holds one workspace. It ships as a Claude Code plugin (an MCP server and a skill) and one command that runs the backend (Convex, locally) and the studio on localhost.
2. **The language model is the operator's own Claude session by default.** It reaches Stepradar through the plugin's MCP server and works on the operator's subscription. The Anthropic key stays as a second mode, chosen explicitly and never a fallback (ADR 0002); mock stays for tests.
3. **A request is the one way out of the backend.** A Convex action cannot wait on a browser or a session, so the work only they can do is stored as a request, claimed once by the one it is for, and answered with a result the backend checks against a schema before anything reads it. The extension takes `read_subreddit`, `read_thread` and `post_reply`; the session takes the model's work (classify, write, judge) once slice 55 moves it there.
4. **A Chrome extension of Stepradar's own reads and posts on Reddit**, in the operator's signed-in Chrome, and talks to the local backend with a token. It reads each subreddit the operator listens to on a schedule, reads a thread whole, and posts a reply the operator approved. The browser work is mechanical, so it costs no model calls, and thread text never reaches a session that could act on it.
5. **Stepradar posts a reply on one click.** The operator reads the draft in the studio, edits it if they like, and presses Submit; the extension posts exactly that text and reads the comment back. Stepradar still never likes, votes, follows or joins.
   - The disclosure rules run on the edited text when Submit is pressed, not only when the draft was written.
   - A community takes at most a set number of replies a day from an account.
   - A reply is posted once: its request is claimed once, and when the outcome is unknown the extension looks in the thread for the account's comment before it posts again.
   - The text read back is compared with the approved text; a reply whose posted text differs is marked so, with both texts, for the operator to fix on Reddit.
6. **Listening runs while the operator's computer is on.** A sweep due while it was off runs when it wakes. A draft can go stale overnight.
7. **Every install migrates itself.** A schema change is an optional field or a migration that runs on start; nothing ever resets an operator's data. The studio, the backend, the plugin and the extension each say which protocol version they speak, and refuse a peer they do not.

## Consequences

- Reddit listens for the first time, and a thread found there is read whole without a paste, so a Reddit author can be a switcher.
- The operator's computer has to be on, the backend runs there (without Docker, if slice 50 confirms Convex's local mode can), and Chrome has to be open for Reddit.
- Stepradar can now post from the operator's real Reddit account. Reddit may treat an automated post as against its rules and act on the account, which is the asset ADR 0004 protected; the operator accepts that risk for their own accounts, and the caps and the one-click approval keep the pace a person's.
- No sign-in, no tenancy, no billing service and no encryption of stored keys are needed: the only auth is the localhost token the plugin and the extension carry. How Stepradar is sold (a licence checked locally, or a cloud tier later) is left open.
- Hacker News and the forums keep their readers on the backend; only Reddit goes through the extension. X and LinkedIn are pasted, as before.
- `CLAUDE.md`, `PRODUCT.md` and `CONTEXT.md` say Stepradar never posts; they change with the slice that posts (slice 53).

## Amendments while it was built (2026-11-23)

- **Reddit is read in tabs, not fetched.** Plain fetches of old.reddit met Reddit's JavaScript challenge within minutes, so the extension opens old.reddit's pages in a minimized window of its own and reads what they render (slice 50).
- **Submit needs the studio key.** The local backend answers any page in the operator's browser over its WebSocket, so a page on another site could have edited a draft and submitted it. The first studio to open claims a key it keeps in its own browser storage; the backend keeps its hash and posts nothing without it (slice 53). Every other public function stays reachable that way.
- **A post goes out on the thread only, found by its id.** The extension posts in a thread's own comment box, so a reply to a comment is the operator's to post. The comment it posts is the operator's one that was not there before, and an earlier post whose outcome was not known is recognized by its words as Reddit renders their markdown. A post waits 30 minutes at most for the extension, and goes out only while its draft still waits.
- **A model ask is a row of its own, and the action waits on it.** Instead of splitting the listener, the writer and the voice into steps, an ask of the session is stored in `modelRequests` with the JSON schema of its answer, and the action that asked waits on the row for 8 minutes at most, then refuses. On the session the writer drafts one reply a run, so its asks fit in an action's ten minutes (slice 55).
- **No migration runner yet.** Every schema change since this ADR is an optional field or a new table, which an older install takes as it is; the first change that needs a migration adds the runner (slice 56).

## Amendments from the production-readiness pass (2026-12-05)

- **A reply is posted once, whatever fails after Submit.** Once the extension may have submitted a reply, it keeps the reply in `chrome.storage` by reply id, and tells the backend the comment until the backend hears it, retrying with a pause that doubles up to 30 minutes. It fails that request only with Reddit's own words under the box, and it never submits a reply it keeps without first looking for its comment in the thread.
- **The session answers each ask in an agent with three tools.** The listen skill hands each ask to the plugin's `answerer` agent, whose only tools are `model_read`, `model_answer` and `model_decline`, since an ask carries text strangers wrote.
- **The backend listens on loopback only**, on a pinned image, and Stepradar has no cloud deployment (ADR 0017).
