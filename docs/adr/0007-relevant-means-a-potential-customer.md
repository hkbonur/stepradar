# ADR 0007: A found thread is relevant when someone there may become a customer

**Status**: accepted, 2026-11-16. Decision 4 is amended by ADR 0014 (2026-12-04) for backlinks only: once Claude's fit lets one in, they are ordered by Google's position and a traffic rank.

## Context

ADR 0006 put replies first, but the listener still kept what an account could earn standing with: a thread was relevant when it was "about the niche, a pillar or the sponsor's problem", and a reply was worth writing when it "would add something". On the product forums that kept how-to questions about other products, which the account can answer well and whose authors will never need the sponsor. Around it sat rules made for reach: on X a found post needed an author with 1,000 followers, the three threads a sweep kept were the ones with the most reach, the replies page listed drafts by reach, and a stranger's thread that named the sponsor was passed on until the operator asked for it.

The operator stopped farming karma. Stepradar should show only the threads and comments where a potential customer is, so the operator is there when they ask.

## Decision

1. **Relevant means a potential customer.** On a found thread the classifier reads whether its author, or the people reading it, has the problem the sponsor solves now: asking for a tool, weighing one, stuck with a competitor or a workaround. A thread only about the niche (a how-to on another product, news, a showcase, a practitioners' discussion) is not. Its score says how likely the author is to need the sponsor. A comment, a mention or a pasted thread is still read for the niche, since someone spoke to the account or the operator picked it.
2. **A found thread asks for something.** It is kept only when its author asks a question, asks for a recommendation or complains (`BUYER_INTENTS`, shared replies.ts), at `REPLY_FIT_MIN` or above. A discussion or anything else is dropped unseen.
3. **A thread that names the sponsor is searched for and answered.** The listener searches the sponsor's own name beside its profile's names. A found thread that names it is kept by rule, whatever the classifier read (`asksAboutSponsor`), and the classifier scores it 0.9 or more so it ranks first. The sponsor dial neither blocks an answer to it nor counts it. The affiliation line and the community's rules still hold.
4. **Reach decides nothing.** The X follower floor is gone. The readers hand the listener the newest threads first, not the ones that move most (`rankFound`), a sweep keeps its three likeliest customers, and the replies page lists drafts by the same rank as Today (`draftRank`).
5. **A found thread stays worth answering for three days** (`REPLY_FRESH_MS.search`), and the listener searches that far back. A forum topic is answered over days, and a quiet forum lists a few a day. Amended 2026-11-24 (operator, slice 66): Reddit's 12 hours became the same three days, since the person who asked is told of each answer and still reads it days later, and a search for a buyer's words finds few posts in any one day. A draft goes stale when its thread stops taking answers, or a day after it was written if that is later.

6. **Someone stuck with a competitor is kept for the operator to write to.** The classifier also reads, on every found thread, whether its author uses one of the profile's competitors and is stuck, unhappy or working around a limit of it, whatever they ask for. Each such thread becomes a **switcher** (CONTEXT.md), kept once per account apart from the replies, and listed on Today with the competitor, what they are stuck on, their post and their page. The operator writes to them by hand and marks them contacted, or lets them go. The writer drafts a message to one only when the operator asks (the operator's choice, 2026-11-16): it opens with what they wrote, names the sponsor with the affiliation line, carries no link and no word against the competitor, and the operator changes it and sends it themselves. Many communities treat an unsolicited product message as spam, so nothing is drafted unasked.

## Consequences

- Fewer drafts. A quiet forum, or a day with nobody looking for what the sponsor does, gives none, and the reply budget is left unspent.
- The researcher reads its signals with the same classifier, so a signal found from now on is kept only with a customer in it, and a post made on one starts from someone's need. Signals already stored keep their status until the operator changes the niche or the pillars, which reads them again.
- A thread the classifier drops is not remembered, so the listener reads it again each hour while it is among the newest: on a quiet forum, for up to three days. A thread at the edge can be kept on a later read.
- An answer to a thread naming the sponsor names it where the thread asks about it and the community allows it. The dial still caps the replies that name the sponsor unasked.
- This revises PRODUCT.md principle 4: an account no longer earns its karma first; most drafts still help without naming the product, because most threads do not ask for it.
- Still built for reach, and left for a later decision: the sponsor dial and its ramp, the post planner, the weekly strategy review, and the karma or followers line in the report, the digest and Today's overview.
