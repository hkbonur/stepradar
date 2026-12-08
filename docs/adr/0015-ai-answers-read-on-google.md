# ADR 0015: AI answers, what Google's AI Overview tells the sponsor's customers

**Status**: accepted, 2026-12-05. Amends ADR 0008 (decision 1) and ADR 0014 (decision 2, and its "Left for later" line). Amended by ADR 0018 (decision 6: a cited Reddit thread becomes a ranked thread; decision 8: protocol 8 raised) and by ADR 0024 (decisions 6 and 7: a cited page the operator adds, the page's look).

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

## Amendment, 2026-12-05: ChatGPT, once its page is read signed out

The operator asked whether Stepradar should read ChatGPT too, and chose to (2026-12-05), in this order: Google's reader first (decision 3), then ChatGPT. They chose it knowing OpenAI's terms forbid automated access, as they chose Google's knowing Google's (ADR 0014, the operator's answers).

- **Signed out, never under the operator's account.** As with Google (decision 3): an incognito window of the extension's own. Signed in, the account's memory and history would also shape the answer.
- **The evidence comes first.** Before any reader is built, the operator asks one AI question on chatgpt.com in an incognito window, waits for the whole answer, and a script they run in its console records what a signed-out visitor sees. It records whether ChatGPT answers at all signed out, whether it searched the web, whether it shows its sources (in the answer, or behind a Sources button) and as what links, and whether a check meets the window.
- **Only with sources.** ChatGPT is a second engine of the AI answer pass only if a signed-out answer cites the pages it read; an AI answer is worth keeping for its cited pages (decision 6). Without them, whether it names the sponsor alone is decided again, never read signed in.
- **No key.** OpenAI's API with web search would read it without a page, but it needs a key, which ADR 0010 rules out.

Once built, an AI answer records which engine gave it, each question shows one per engine, and the pass asks each engine in turn. Decision 4 still holds for Google: ChatGPT's reads are not counted against it.

## Amendment, 2026-12-05: Google's AI Overview, as read signed out

The operator was away and asked for the feature built without them, so Claude read Google itself rather than wait on a script run in their console (Consequences). It read from a fresh Chrome profile with no sign-ins, cookies or history (the same as an incognito window), driven over Chrome's debugging protocol, on the operator's address, for three AI questions and three searches that are not questions.

- **Shown signed out.** Each of the three AI questions got an AI Overview, as did "gmail login". "weather oslo" and "n8n.io" got none. Google showed no consent page and no check.
- **On the page, hidden, then streamed in.** An AI Overview is one element (`[data-scope-id="turn"][data-aioc]`). It was on the page from the start, or within half a second, hidden and holding only its scripts' text. It then streamed in over a second or so, also in a minimized window: a read the moment it showed caught 266 characters of an answer that ended at about 1,800. Its Good response button showed once the last of it was written, in every read. So the reader waits up to 3 s for the element, takes its absence then as no AI Overview, reads it only once that button shows, and fails the pass if it has not after 20 s.
- **Not folded.** No AI Overview read had a Show more. Decision 3's "opens it whole where Google folds it" has nothing to open, and the reader presses nothing.
- **Cited pages.** An AI Overview links the pages it cites four ways: a chip after a passage naming the site, links in its text, quotes, and a list of sources beside it. The list shows three; its Show all did not open on a script's click, nor on a click from the debugging protocol in a minimized window. So a citation is every page linked anywhere in the AI Overview, once each, titled by the source list where it is there, else by the link's words, else by the chip's site name. The three AI questions linked two, seven and eight pages. A page shown only behind Show all, or behind a chip's "+1", is not read.
- **Links are `/goto`, as the results' are.** Each answered with a 302 to the page, read from its `Location` as the backlink pass reads a result's (ADR 0014, amendment). A citation keeps its title and the address, or why the link was not followed, like a backlink result's link; the cited page is never opened.
- **The text is the answer alone.** The text kept, and read by code for names (decision 5), is the answer's column without what it shows beside its words: what Google leaves out when the answer is copied (a video's card with its title and channel, the site name beside a chip), what it marks to skip when highlighting (the marks around a highlighted passage), the citation chips, and the cards quoting a cited page over its site's name. A chip or a quote's byline ("Tally Forms", "Gatheroo") names a site the answer itself may not name. A cited page kept as a backlink is titled by its own page, not by its label in the AI Overview, which may be its site's name or a quote.
- **Cited pages go to the next backlink pass.** Decision 6's first half is built: the next backlink pass reads the pages the newest AI answer for each AI question cites, on sites its host rules leave, ahead of round-ups and every other result. A backlink kept from one shows "Cited by Google’s AI Overview for …" where a result shows its place on Google. A cited Reddit thread stays a link on the AI answers page.
- **Protocol 8 waits for the operator.** The extension's reader is built (`ai-overview-page.ts`, `google-ai.ts`). Raising the protocol to 8 makes Stepradar refuse the extension and the plugin the operator runs until they reload both, which would stop the listener while they are away. Until they raise it, rebuild the extension and reload it and the plugin, an AI answer pass in real mode is refused as before.

## Amendment, 2026-12-05: ChatGPT, as read signed out, and why it is not built

Claude read chatgpt.com from the same fresh profile as Google's AI Overview (amendment above), with the operator away. It asked one AI question, "What's the best form builder that works with n8n?".

- **It answers signed out, and shows its sources.** It showed a cookie banner (Reject non-essential was pressed), a sign-up prompt beside the composer, and no check. The answer named Tally, Fillout, Typeform and Jotform. It linked pages directly, each address with `utm_source=chatgpt.com` and no redirect, showed a source chip after a passage ("Tally +2"), and a View sources button that a script's click did not open. So the amendment's condition, that a signed-out answer cites the pages it read, holds.
- **It draws nothing in a minimized window.** With the window minimized the page was empty: no composer, no send button, no answer. A question typed and sent while the window was on screen but behind others was answered (the address moved to the conversation), but the answer drew only once the window was brought to the front. While the page counted as hidden, neither a script's click on the send button nor Enter sent the question; a click from Chrome's debugging protocol did.

ChatGPT is therefore not built. Every read the extension makes runs in a minimized window that it never brings forward (ADR 0009, ADR 0014). Reading ChatGPT would need a window on the operator's screen while it answers, and probably Chrome's debugger permission for the clicks, which shows a bar on every page while it is used. Either is the operator's to decide, so it is decided again with them. Until then AI answers come from Google alone, and nothing about ChatGPT is shown.
