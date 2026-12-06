# ADR 0010: Two platforms, the session as the only model, and an inbox

**Status**: accepted, 2026-11-23. Supersedes ADR 0005 (keys stored in the backend), ADR 0009's decision 2 where it keeps the Anthropic key as a second mode, and the parts of ADR 0004 and 0008 that keep Hacker News, X, LinkedIn, the web search and the pasted thread.

## Context

After slices 50 to 56 Stepradar could run on the operator's Claude session and read Reddit through its extension, but everything built before stayed: five platforms, three API keys for Reddit's OAuth app, the Anthropic key, the Serper key for a web search, web push, a learned voice, five pages per account and a separate checklist. The operator asked for it to be simplified for the people who will install it.

Read on the live workspace that day: two forum accounts and one paused Reddit account; no Hacker News, X or LinkedIn account; 26 replies and none posted; no Reddit connection; the Serper key never set, so the web search and the community finder never ran; one push device; no learned voice; one imported history item; no rule or fact written.

## Decision

1. **Reddit and forums are the only platforms.** Hacker News, X and LinkedIn go with their readers, draft shapes, link parsers and the X archive import.
2. **The session is the only language model.** The classifier, the writer and the judge ask the operator's Claude session through requests; the Anthropic key mode, the stored keys (`providerKeys`) and every key field go. While no session listens, the work waits, and the inbox says so. Mock stays for the tests and the demo seed.
3. **Reddit is read only through the extension.** The Reddit OAuth app, its keys, `connections` and Connect Reddit go. The extension also reads the comments under the operator's posted Reddit replies for a week. Reddit mentions and the account's own Reddit history are no longer read.
4. **No web search.** Serper, the daily web search, the community finder and the unread thread waiting for a paste go. Paste a thread goes too: drafts come from listening, comments, and a dropped thread the operator wants all the same.
5. **No voice and no notifications.** The learned voice, the history import and the voice page go; an account's profile is its handle, niche, tone, affiliation line and reply budget, with the sponsor dial fixed. Web push, the morning digest, quiet hours and the notification list go.
6. **One inbox, one account page, one setup.** Today becomes the inbox: one list of what waits, blockers first, with the open item beside it. The checklist and the next steps fold into it. An account has one page. The setup goes step by step, each step checked before the next: the product, Claude Code, the extension, the account, where it listens, a first listen.

## Consequences

- Nothing is drafted while Claude Code is closed. A sweep due then is read, and its threads wait for the next session; an ask that waits 8 minutes fails its job, and the next sweep hears those posts again.
- No key is stored anywhere, so a leaked backend holds no credential but the extension token's hash and the studio key's.
- A forum reply posted by hand is still found by the match; a Reddit reply is posted by Submit and needs none.
- Removing a platform is hard to reverse: its reader, draft shape and tests are deleted, and the operator's live rows are migrated, not reset. Adding one back is a slice of its own.
- The tables and fields that go are cleared on the live workspace by a one-off migration before the schema drops them.

## Amendments

- **Reddit search through the extension (slice 63, 2026-11-24).** Decision 4 took the web search out with Serper; on the live workspace the hourly sweeps of ten subreddits' newest posts then read about six new posts an hour and kept none in a day, while the people who need the product name a competitor or a symptom anywhere on Reddit. Old.reddit's own search, read by the extension like a subreddit (no key, the operator's own Chrome), stands in for it on Reddit: each sweep also asks a `search_reddit` request for four of the product profile's queries in turn, over all of Reddit, newest first, and a thread found in a subreddit the account does not list is read under that subreddit's rules. A post read whole brings its first 15 comments, so the classifier reads a need said in a comment, and a commenter stuck with a competitor is a switcher. The account page counts what the listener read and kept in each community and by each query over 30 days, so the operator can drop a community where nobody is a customer. Forums are unchanged; the web search stays out.
- **Forums on Gainsight inSided are read (slice 72, 2026-11-25).** The Zapier account never listened: community.zapier.com runs inSided, not Discourse, and the inbox said "listens nowhere". An inSided forum is read from the backend the way ADR 0011 reads the Typeform Community: the pages a visitor without JavaScript reads, by the JSON their widgets carry, a page every three seconds under Stepradar's own User-Agent, and only paths its robots.txt lets every visitor read. Zapier's robots.txt disallows search (`search?q=`), sorting (`sort=`), a post by id (`postid=`) and members' pages (`/members/`), so the reader lists the recently active topics (`/activity/recent`, `?page=N`), reads a topic whole through `/topic/show?tid=`, and reads the code of conduct a page links to as every category's rules. It never searches by the product profile's words and never reads the account's own posts: no match and no comment reading there, the operator gives the link to what they posted. A forum is detected as Discourse, then inSided, at setup; one stored as other software is looked at again by its sweep in real mode, and kept as inSided once found so.
- **X and LinkedIn back, searched through the extension (ADR 0013, 2026-11-27).** Decision 1 is amended: X and LinkedIn are platforms again, read only by their own search in the operator's signed-in Chrome, for the product profile's queries, and posted by hand.
- **Google searched for backlinks (ADR 0014, 2026-12-04).** Decision 4 is amended for backlinks only: once a week the extension reads Google's first results page for the workspace's backlink searches in an incognito window, never under the operator's Google account. The listener still searches no web.
- **X and LinkedIn out again (ADR 0023, 2026-12-06).** Decision 1 stands as first written: Reddit and forums are the only platforms.
