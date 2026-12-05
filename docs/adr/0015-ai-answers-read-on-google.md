# ADR 0015: AI answers, what Google's AI Overview tells the sponsor's customers

**Status**: accepted, 2026-12-05. Amends ADR 0008 (decision 1) and ADR 0014 (decision 2, and its "Left for later" line).

## Context

The operator asked for a third way to find where the sponsor's customers are, beside threads and backlinks. Of the suggestions they took this one. A customer now asks an AI assistant which tool to use, as well as asking a forum. Many such answers run a web search first and summarize the pages it brings up, citing them. Whether the answer names the sponsor depends on whether those pages do. Stepradar cannot make an answer name the sponsor. It can show which pages the answers are built from, so the operator answers the threads and writes to the sites that count most.

That reaches past two decisions. ADR 0014 decision 2 reads Google's results and "no ad, AI Overview or video", and leaves "the pages an AI Overview cites" for later. ADR 0008 decision 1, as ADR 0014 read it, keeps signals and backlinks and drafts for both, nothing else. An AI answer is neither a signal nor a backlink: it points to both.

Nothing about Google's AI Overview has been read signed out yet. The signed-in read of 2026-12-04 (ADR 0014, Context) saw one above the results. The signed-out read of 2026-12-05 (ADR 0014, amendment) did not record whether one was shown.

## Decision

1. **An AI answer** (CONTEXT.md) is what Google's AI Overview tells a signed-out visitor for one of the workspace's AI questions, read as shown. It keeps:
   - its text;
   - whether the text names the sponsor, and which of the product profile's competitors it names;
   - the pages it cites, each with its title and address;
   - when it was read.

   That Google showed no AI Overview for a question is kept as such, never as an answer that leaves the sponsor out. An AI answer belongs to the workspace, like a backlink. From now on Stepradar keeps signals, backlinks and AI answers, and drafts for the first two. That is how ADR 0008 decision 1's "nothing else" reads.
2. **AI questions.** The workspace keeps up to ten **AI questions**, what a customer would ask an AI assistant when they have the problem the sponsor solves, written as a person asks ("What's the best form builder that works with n8n?"), not in search words. Claude proposes them from the product, its website and the product profile, and the operator edits them before they are saved, as backlink searches are (ADR 0014, decision 2).
3. **Read once a week, signed out, by the extension.** An **AI answer pass** runs once a week, or when the operator asks (Ask now), for every AI question. It is one `read_ai_overview` request to the extension, which reads Google as ADR 0014 decision 2 says: in a minimized incognito window of its own, never under the operator's Google account, Reject all on a consent page, and Google's check failing the request. For each question it opens Google's results page, waits for the AI Overview to draw, opens it whole where Google folds it, reads its text and the links it cites, and opens no cited page. Each question is asked once a pass (the operator, 2026-12-05): an answer is one sample, shown with its date.
4. **Never beside a backlink pass.** Both read Google from the operator's address. The weekly AI answer pass does not start while a backlink pass waits on Google, nor within six hours after one started, and the weekly backlink pass waits the same way on an AI answer pass. Asked by hand, either is refused while the other waits on Google.
5. **Named is read by code.** Whether an AI answer names the sponsor or a competitor is read from its text by code (shared `namesWord`), as round-ups are (ADR 0014, amendment). No session reads it and no score is made from it: the AI answers page shows each answer as measured ("Names Formstep", "Leaves Formstep out; names Jotform and Tally", "Google showed no AI Overview"), with when it was read and how the answer before it stood. An AI answer pass asks nothing of the session, so it runs while none listens.
6. **What the cited pages become.** A cited page is where the effort should go:
   - on a site a backlink pass would read (not the sponsor's own, not a platform the listener reads, not a video site), the next backlink pass reads it first, as a round-up is read first;
   - on a platform the listener reads (a Reddit thread, most often), the AI answers page links it. How such a thread, often old and found by no account, becomes a draft is decided when it is built.

   Until each is built, the AI answers page shows the cited pages with their hosts, and nothing more.
7. **On an AI answers page.** AI answers get a page of their own in the sidebar (the operator, 2026-12-05). It shows the last pass and Ask now, then each AI question with its newest AI answer, and the AI questions to edit. A failed pass is a red blocker in the inbox with Retry, like a failed backlink pass. Nothing about an AI answer waits in the inbox: it asks the operator for nothing.
8. **Protocol 8.** `read_ai_overview` needs an extension that knows it.

## The operator's answers, 2026-12-05

- **Google only, first.** Of Google's AI Overview and Perplexity, they chose Google, which reuses the incognito search the backlink pass already runs. Perplexity, a new site with its own terms and bot check, is left for a decision of its own.
- **The term is AI answer.** A bare "answer" would clash with a site answer (ADR 0014).
- **Once a week**, one sample per question, since Google already left 36 of 77 backlink results unfollowed on the first pass.
- **A page of its own**, not a section of the Backlinks page, since cited threads go to the inbox rather than to backlinks.

## Consequences

- **The evidence comes first.** Building the extension's reader starts by reading three signed-out results pages in the operator's incognito window, by a script they run in its console, as ADR 0014's amendment did. The read establishes whether an AI Overview is shown at all, whether it draws late or folded, and whether its links are direct or Google's `/goto`. If none is shown signed out, the feature is decided again, never read signed in. Until the reader is built, the extension cannot answer `read_ai_overview`, so an AI answer pass in real mode is refused with that reason.
- **More requests to Google.** Up to ten more results pages a week, from the same address as the backlink pass. Decision 4 keeps them apart.
- **An answer varies.** Google's AI Overview changes between reads, by country and by the visitor. One sample a week is a trend, read like a backlink's position.
- **It guarantees nothing.** An AI answer that leaves the sponsor out is a pointer to the pages to work on, never a promise that working on them changes the answer.
- **Left for later**: Perplexity, ChatGPT and other assistants; asking a question more than once a pass; a cited Reddit thread as a draft (decision 6).
