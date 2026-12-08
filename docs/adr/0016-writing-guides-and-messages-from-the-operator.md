# ADR 0016: Writing guides, and messages written as the operator

**Status**: accepted, 2026-12-05. Amends ADR 0011 (decision 4) and ADR 0014 (decisions 5 and 8, and the operator's answers of 2026-12-05). Amended by ADR 0024 (decision 1: lessons beside the writing guides).

## Context

The operator found the messages drafted to backlinks' sites stiff, and gave their own rules for a backlink request, with an example email for Formstep. They asked to be able to write rules like these for every kind of draft that reaches a person, and asked for a set for the others (an answer to a site, a message to a switcher, a reply, an answer to a comment). The rules ask for things the drafts did not do:

- **Reference something specific from the page.** The writer saw the page's title, its kind, who reads it and where the sponsor would sit, never its text, so it could not, and the rules forbid inventing it.
- **Written by the founder.** The message was written as an account the operator picked ("In the tone of"), in that account's tone, rules and facts, with its affiliation line, so an email to an editor sounded like a Reddit account. The operator asked to drop the picker.
- **A subject line, a greeting and "Best,".** The writer wrote neither a subject nor a sign-off.
- **The affiliate program in one short line**, with its link and no terms ("We also have an affiliate program if that's something you're interested in"). Code added a paragraph with the commission as stored (ADR 0014, decision 5).
- **A closing that lets the site say no**, in the writer's own words ("No worries if it's not a fit. Just let me know and I won't follow up."). Code added one fixed line (ADR 0014, decision 8).

An account's rules and facts (CONTEXT.md, "Memory") hold short sentences, up to 280 characters each, for one account. A guide like the operator's runs to thousands of characters and holds for every account.

## Decision

1. **A writing guide** (CONTEXT.md) is the operator's own rules for one kind of draft: backlink requests (the first message, the follow-up, asking back), answers to sites, messages to switchers, replies, and answers to comments. The workspace keeps them, one per kind, up to 10,000 characters each. Stepradar ships one of each, without a sponsor's name, and the operator replaces any of them with their own on the Settings page, or goes back to Stepradar's. The writer reads the guide for the draft it writes, and the judge reads it for a message to a backlink's site. The guide comes after the rest of the prompt, and where the two disagree the rest wins: code checks it, and the ground rules hold (disclosure, links, no payment or link in return, the weekly budget). An example in a guide is a shape, never words to copy, since two first messages too alike are written again.
2. **A message to a backlink's site is written as the operator**, in the first person, as the founder of the sponsor, after the guide: no account is picked, so no account's tone, rules, facts or affiliation line hold. It says in its own words that the writer builds the sponsor ("I'm building Formstep", "Formstep, a tool I built"), which code reads in the sentence that names it. The same holds for a message to a switcher found with no account (ADR 0011, decision 4). A switcher an account's listener found is still written to from that account, in its tone, with its affiliation line, and now after the guide too.
3. **The page is read again before a message that speaks of it**: a first message and asking back. The backend reads it as a pass does (ADR 0014, decision 4), and the writer and the judge get its text, tagged as data. A page that cannot be read now refuses the draft and says why, rather than letting the writer guess what it says. The judge checks that every detail the draft gives of the page is true to its text.
4. **A message that starts a thread has a subject line** (a first message, asking back), at most 80 characters, which the studio shows to change and copy and puts in the mail app's link. A follow-up and an answer go in the same thread and have none. The writer writes the greeting and the sign-off ("Best,") with no name after it: the operator's mail app adds theirs.
5. **The affiliate program, named in a first message.** Where one is stored, a first message names it once, in a short line of its own with its signup link, and no commission, rate, amount or window, which code reads for. Its terms, as stored, go only in an answer to a site that asked for money, after the writer's text, as before. A follow-up and asking back say nothing of it. Inclusion never depends on it.
6. **The writer writes the closing that lets the site say no**, after the guide, on every message written cold; code checks that the closing says so (not a fit, no worries, won't follow up or write again). The fixed line code added is gone. An answer to what the site wrote needs none.

7. **A first message is short** (2026-12-08). The operator got a request for their own list that they liked: who writes, which page with its address, one question, and please forward this. Stepradar's guide for backlink requests now asks for 60 to 100 words in that shape, where it asked for 100 to 160. What that request left out stays: one sentence on the product, where it would sit, which shows the page was read, and the way to say no. A first message may link the editor's own page beside the sponsor's and the signup page.

## Consequences

- Messages read like one founder writing to one editor about one page, and name what the page says. A page that blocks Stepradar's reader between the pass and the draft gets no message: the operator writes it themselves.
- The account picker is gone from the backlink card and from a switcher found with no account. Messages drafted before keep the account they were written as; nothing reads it.
- A reply draft's brief and its draft chat (ADR 0012) do not read the reply guide yet: their variants and revisions keep the account's tone, rules and facts only.
- Two first messages of a guide's shape share its greeting, closing and affiliate line; the paragraphs a message copies word for word from the guide, whatever link they end on, are left out before it is compared with earlier ones. A short message needs this more: its fixed lines are half of it.
- A guide sits in every reply's prompt, so a long reply or comment guide lengthens every draft's ask. Stepradar's are kept short.
- The judge fails a message that breaks the operator's guide. Where an operator's guide asks for what code forbids (a second link, say), code wins: the writer is told so, and a draft that keeps the guide over the rule is written again.
