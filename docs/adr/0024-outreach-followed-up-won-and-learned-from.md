# ADR 0024: Outreach followed up, won, and learned from

**Status**: accepted, 2026-12-08; decisions 1 and 2 built, the rest not yet. Amends ADR 0014 (decision 6, and the live check as built: what makes a backlink live, how often a live one is read), ADR 0015 (decisions 6 and 7: a cited page the operator adds, the page's look), ADR 0016 (decision 1: lessons beside the writing guides), ADR 0019 (decisions 2 to 4: what the operator adds, and the order), ADR 0020 (decisions 5 and 8: people without an address, follow-ups and the budget), ADR 0021 (decision 6: people) and ADR 0022 (decisions 4 and 5: the marks and the pointers).

## Context

The operator asked to add the pages an AI answer cites to the backlinks, to see AI answers as a chat, to track what was won and hear when a link is removed, to follow up with prospects, to have Claude learn from their edits and from what was won, and for a clearer studio, naming "Find more" on the Segments tab as buried.

Read in the code and the operator's own workspace on 2026-12-08:

- **Cited pages.** A backlink pass already reads the pages AI answers cite first (ADR 0015), by its own rules. Of the 39 results it remembers, 22 were passed over as a rival's or a suite's and 4 were kept. The operator has no way to add one.
- **Edits are lost.** A drafted email is changed in the browser only. The backend keeps what Claude wrote, never what was sent.
- **No results yet.** The workspace holds 4 backlinks and 8 prospects, all let go or said no, and none live or signed up.
- **People.** 3 of the 8 prospects have a named person. The other 5 have a general address.
- **A page that turns Stepradar away reads as one without the link.** The live check takes a 403 as nothing found, so a live backlink whose site starts blocking Stepradar becomes lost.

## Decision

1. **The operator adds a cited page.** Each page an AI answer cites has Add to backlinks. The backend reads that page and its contact pages, and the session reads it as in a pass, but the operator's click decides. A rival's page, a suite's page or a poor fit is kept, with a warning that says which. These are still refused, with the reason:
   - the sponsor's own site, a forum its accounts take part on, a social site (Reddit, X, LinkedIn) and a video site;
   - a domain that said no or takes no submissions;
   - a domain where a backlink or a prospect stands or was written to within a year (ADR 0014, decision 8; ADR 0020, decision 7);
   - a page that links the sponsor already;
   - a link the extension could not follow.

   A page a pass passed over before can be added. A page Stepradar cannot read is added with that said, and the operator writes to it themselves. With no session listening, the click is refused with how to start one.

2. **AI answers look like a chat.** The AI question is a bubble at the right, and the AI answer stands at the left with what it names and its cited pages. The newest answer is open, and each earlier one is a line that says whether it named the sponsor and opens with a click. Nothing is typed there, so it is no third chat (PRODUCT.md, principle 6).
3. **Won.** The studio says **Won** for a prospect that signed up and for a live backlink. The code keeps `signed_up` and `live`. There is no mark for a paying customer and no amount.
4. **A backlink marked won is checked at once.** The operator marks it, and Stepradar reads the page:
   - the link or the name is there, by the live check's rules: it is live;
   - it is not there: the studio says so, and the weekly reads go on;
   - the page turns Stepradar away: it is live on the operator's word, shown as one that cannot be watched.

   A page that turns Stepradar away never makes a live backlink lost, whoever found it live. A page that is gone (404 or 410) does.

5. **A removed link is heard of within about eight days.** A live backlink's page is read each week instead of each month. One that shows less than it went live with is read again the next day, and is lost only if that read agrees. A lost backlink is a red strip at the top of the inbox with Ask for it back, until the operator asks back or lets it go.
6. **Two follow-ups to a prospect**, due 4 and 14 days after the first email. The second is never due sooner than a week after the first follow-up went out. On the day, the prospect waits in the inbox, Claude drafts the follow-up when asked, and the operator sends it and says so. Any mark (wrote back, won, said no) or letting it go ends them. A backlink keeps its one follow-up after a week.
7. **Fifteen first emails a week to prospects, follow-ups beside them.** A follow-up due is never held back by the budget. The backlinks' budget is unchanged, and its follow-ups still count.
8. **A person needs no address of their own.** A prospect's people may be named by its site without an address. Code keeps such a person only when their name is on the page they were read from. The email greets them and goes to the organization's published address, or through its form. The operator can pick another of the people before drafting. No address is guessed, and nobody is looked up outside the site.
9. **What was sent is kept.** When the operator says an email went out, Stepradar keeps the subject and text as its editor held them, beside what Claude drafted.
10. **Lessons** (CONTEXT.md). After an edited email is sent, the session compares the two versions and writes, changes or leaves the lessons for that kind of email. The next draft follows them. They are listed under the writing guide of the same kind, where the operator changes or removes any. They are kept for backlink requests, answers to sites and messages to prospects, at most twelve a kind (a first value). Where they disagree, the code's checks win, then the operator's writing guide, then the lessons. A lesson the operator removed is not written again. Saying an email went out never waits for a session; the comparison does.
11. **Learning from results starts at ten.** Backlinks and prospects each count their emails with a known result:
    - **a win**: live, or signed up;
    - **no win**: said no, let go by the live check, or no answer 14 days after the last follow-up.

    From ten on, the session also compares the emails that won with those that did not, and a lesson from that shows its count ("3 of 8 won"). The order follows too. Backlinks of the kinds of owner that win come first after the cited pages, and new prospects of the segments that win come first. A kind or segment with fewer than three known results keeps its place. Nothing is hidden, and no pass keeps or drops a page because of it.

12. **A page's main action is in its bar.** Find prospects is in the Prospects bar and asks which segment. On the Segments tab the bar has Add segment instead, with its three ways: talk it through with Claude, research segments, or write one. The segment list then holds segments only, and an open segment keeps its own Find prospects.

## Considered options

- **One follow-up to a prospect**, as for backlinks, was recommended. The operator chose two.
- **Won when they pay**, as a mark after signed up, was recommended. The operator chose signing up, so a free account counts as a win.
- **Lessons that wait for approval**, or the last emails shown to the writer with no lessons. The first stops learning when nobody clicks. The second cannot be seen or corrected, and invites copied phrases.
- **Guessing an address, or searching Google for the person.** The first bounces and is legally riskier; the second adds searches that can bring Google's check.

## Consequences

- **More cold email.** A silent prospect gets three emails, and a full week can reach about 45. ADR 0020 counted on one message a year to keep it from reading as a campaign, and that is weaker now. In Norway and the EU, marketing to a named person's work address may need their consent first. The way to say no stays in every email.
- **Adding a site again forgets the last time.** A page that was let go, and last written to over a year ago, starts over when the operator adds it, without its old message and answer, so its first result no longer counts.
- **Learning sees only Stepradar's editor.** What the operator changes in their mail app is not kept.
- **Learning starts from nothing.** The emails drafted before this have no sent version to compare, and there are no wins yet.
- **The pointers move.** Prospects not heard from, and a segment that stays silent, count 14 days from the last follow-up, not from the first email (ADR 0022, decision 5).
- **The numbers are first values**: twelve lessons, ten results, three per kind or segment.
- **PRODUCT.md, DESIGN.md and CLAUDE.md** change with the code that makes each decision true.
