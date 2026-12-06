# ADR 0022: Segments talked through with Claude, and what came of each kept

**Status**: accepted, 2026-12-06. Amends ADR 0021 (decision 2: where proposed segments come from and what a research replaces), ADR 0020 (decision 7: what a contacted prospect keeps) and ADR 0012 (the chat on a draft is no longer the only one). Changes PRODUCT.md, principle 6.

## Context

The operator uses Stepradar to find Formstep's first customers and asked for two things it did not do.

The first is a say in which segments exist. A segment came from a research that runs alone and returns eight at once, or from a form the operator fills in from nothing. The research cannot ask who buys today, who the operator can reach or which language they write, so its run for Formstep proposed firms in Norwegian, English, Dutch and German without knowing which of them the operator writes. The operator asked to talk it through with Claude and have what they agree on saved, to search for later. They asked whether backlinks and the inbox need a chat too, and doubted it.

The second is that Stepradar shows and does not guide. It kept when a prospect was written to and nothing after, so nothing told the operator which segment answers. They asked for it to know when a segment brings results, so they can put their time there.

ADR 0021 left "ranking segments by what their passes kept and what was answered" for later. This is that, by the operator's marks.

## Decision

1. **A segment chat.** On the Prospects page, under the kept segments and above the proposed ones, the operator writes to Claude about which kinds of organization to write to, and the session answers each message in one ask: what it thinks in plain words, up to three questions back, and up to three segments. The ask reads what a segment research reads (the product, its website read again), the kept segments with what came of each, the proposed segments that wait, and the turns before. It runs on the session's own model. One message waits at a time, and a turn that fails says why in place, as the chat on a draft does (ADR 0012). Start over removes the turns.
2. **What the chat proposes is a proposed segment at once.** Each segment in an answer is stored as a proposed segment with the likelihood and reason the answer gave, so it is there after the page is closed, and it shows under the answer with Keep and Edit. Nothing is searched for it until the operator keeps it, as for any proposed segment: keeping starts a weekly prospect pass, so only the operator decides it. An answer may revise a proposed segment the operator asked to change, in place, and drop one they asked to drop. A segment of a kind already kept is left out.
3. **A research replaces only its own.** Research segments replaces the proposed segments an earlier research left and keeps the ones a chat proposed; its judge is told of them so it does not propose the same kind twice.
4. **What the operator heard is marked on the prospect.** A prospect written to keeps what came of it: **wrote back** or **signed up**, marked by the operator on its page and taken back the same way, beside They said no. Stepradar cannot read the operator's mailbox, so it never guesses one. A prospect let go keeps what was marked. A segment's **results** are counted from its prospects each time they are read and never stored: found, waiting for a message, written to, wrote back (a signup counts as one), signed up, said no. The segment's card says them, the segments that answer are listed first, and the segment chat and the research read them, so a kind that answers leads to its neighbours and one that stays silent is said to.
5. **Pointers on the inbox.** Up to three lines say where those marks point, each with the one place to act on it: a segment whose prospects wrote back, the best first; the prospects written to over 14 days ago with nothing marked, to mark or let go; a segment where eight or more were written to that long ago and none wrote back; and, while no segment is kept, that nothing is searched for. They show as a card on the quiet inbox and at the foot of the list while items wait. Code counts every one from the prospects; no model is asked and nothing is stored.
6. **No chat on backlinks or the inbox.** A backlink is a page Google showed, judged on what it says; there is nothing to settle with the operator before a pass, and the message to its site already has the draft chat. The inbox is a list of things that already carry their own draft chat. A general chat there would answer questions the operator's Claude Code session answers better, with the same data through the plugin. The segment chat exists because a segment is the one thing only the operator can settle: who they can reach and want as customers.
7. **No protocol change.** The chat's ask is one more purpose and schema among the asks the session answers; the plugin and the extension are asked nothing new.

## Consequences

- **PRODUCT.md, principle 6 changes.** "No chat but the one on a draft" becomes two chats, each bound to one thing: a draft, and the segments. Neither answers general questions.
- **Results are as good as the marks.** A prospect that wrote back and was never marked counts as silent. The pointer for prospects not heard from says so and names both ways out.
- **Small numbers.** Eight emails with no answer is thin evidence against a segment, and one answer is thin evidence for it. The pointers say what was counted and leave the decision to the operator; they change no pass and no order.
- **A chat proposal can outlive its chat.** Start over removes the turns and leaves the proposed segments, which wait until kept or dropped.
- **Schema.** `segmentChatTurns` is new; `segmentProposals.turnId` and a contacted prospect's `heard` are optional, so no stored row changes.
- **Left for later**: the same marks on what listening found (which community's replies brought a signup); ordering new prospects by their segment's results; pasting what an organization wrote back for Claude to read; a follow-up to a prospect not heard from.

## Amendment, 2026-12-06: one segment open at a time

The Segments tab first stacked everything in one column: each kept segment as a card, the segment chat as a card under them, then every proposed segment as a card. With one segment kept, a chat of two turns and nine proposed segments, the operator said the page was a long list that was hard to take in, and asked for one at a time, and the same for AI answers.

- **The Segments tab is a list beside the one thing open**, as Backlinks and the prospects are (DESIGN.md, List and detail). The list names the kept segments, the proposed ones, and the ways to find more: the segment chat, the segment research, and a segment of the operator's own. Each opens by itself, and the address names it.
- **Nothing else changes**: what a chat or a research proposes is a proposed segment at once and shows in the list; keeping, editing and dropping work as decisions 2 and 3 say. A row the chat proposed opens that proposed segment, where it can be edited before it is kept.
- **AI answers follow** (ADR 0015, decision 7): the AI questions are the list, the open one shows its newest AI answer and the pages it cites, and the AI questions are edited on a tab of their own.
- **The account page follows.** It stacked where the account listens, what it posted, how it writes and two folded lists of threads in one column. Each is now a tab of the page's bar, and the account's communities are a list beside the open one, which shows what was a tooltip or not shown at all: why the rules were read as they were, and the rules as read. Its searches, what it posted and the two lists of threads stay plain lists, each under its tab: a row there is one line and a link out, with nothing to open. What Listen now, Pause, Remove and Add did is said under the bar, since a subreddit removed takes its row with it.
- **Settings follows.** Its five sections, unrelated to one another, stood in one column. They are the rows of a list, one open, the two Stepradar works with saying how they stand in their row. A link that led to a section by an anchor in the page (`#claude-code`) opens it by the address (`?id=claude-code`). Activity, Help and the setup stay as they are: a timeline whose rows have nothing to open, prose read top to bottom, and steps already taken one at a time.
