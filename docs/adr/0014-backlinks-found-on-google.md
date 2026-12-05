# ADR 0014: Backlinks, the pages the sponsor's customers read, found on Google

**Status**: accepted, 2026-12-04. Amends ADR 0007 (decision 4), ADR 0008 (decisions 1 and 3) and ADR 0010 (decision 4).

## Context

The operator asked for a backlink hunter. Stepradar should find articles already on the web where the sponsor could be named: comparisons of form builders, but also any page its customers read (for Formstep, n8n tools and tools for accountants). It should draft a message asking the site to list the sponsor, rank the sites so only links worth having are kept, and find perk sites where the sponsor's affiliate program could be offered. It should work out from the product where the product fits.

That reaches past three decisions. A backlink is no customer: the page's readers may be, the site's owner is not, so it is no signal as ADR 0008 decision 1 defines one. Ranking sites by their authority is reach deciding, which ADR 0007 decision 4 and ADR 0008 decision 3 took out. Finding the pages takes a web search, which ADR 0010 decision 4 took out with the Serper key. On 2026-12-04 the operator agreed to widen what Stepradar keeps to the pages its customers read. They chose how to rank them: a free source, or the page's rank on Google. Domain Rating is Ahrefs' own measure, and no source of it needs neither a key nor a paid seat, which ADR 0010 rules out. As the offer, they chose an affiliate link with a commission, and they asked that Stepradar never spam (decision 8).

Read on 2026-12-04:

- **Google's results** for `best form builder for accountants` with `hl=en`, in the operator's Chrome, which is signed in to Google: one query, once, in a foreground tab driven by Claude in Chrome, not by Stepradar's extension or its minimized window. Google showed no check for unusual traffic. An AI Overview sat above seven organic results, each a link holding an `h3` under `#rso`; the next page was `a#pnnext`; some snippets carried a date. Three of the seven belong to form builders: Cognito Forms' landing page, Jotform's template gallery, and a list on AnveForms, itself a form builder. One is a Reddit thread, the listener's to find. Three could name the sponsor: Zapier's list of form builders, FigsFlow's list of proposal software for accountants (FigsFlow sells practice management to accounting firms) and Emergent's list of AI tools for accountants. The operator then ruled out searching under their Google account, and no signed-out results page was read that day.
- **The pages**: each of the four articles answered a plain fetch with 200 under a tool's User-Agent; their robots.txt was not read. Two carried `datePublished` and `dateModified` in their JSON-LD (FigsFlow's modified 2026-11-27), and FigsFlow's carried two `mailto:` addresses.
- **Tranco** (tranco-list.eu), a research ranking of the million most visited domains, folded from five lists. `GET /api/ranks/domain/<domain>` answers without a key with the domain's daily ranks over the last month (zapier.com 2,912 and emergent.sh 20,814 on 2026-12-03), with an empty list outside the top million (figsflow.com, anveforms.com, formstep.io), and with 429 past one query a second. One of its five lists is Cloudflare Radar's, under CC BY-NC 4.0.
- **Formstep's affiliate program** (formstep.io/affiliate/): a site joins on Affonso (formstep.affonso.io); the commission comes in tiers with plan limits, the customer gets a discount through the link, and the partner terms forbid spam among other things. Its figures are Formstep's data, read from that page into the workspace when the operator saves them, not written here.

Of the three pages that could name the sponsor, Zapier's and Emergent's are on domains in Tranco's million and FigsFlow's is not. A traffic rank as the floor would pass over a page on Google's first page for the words a customer types, on a domain no list counts.

## Decision

1. **A backlink** (CONTEXT.md) is a page on someone else's site whose readers may need the sponsor, where the sponsor could be named and linked: a list of tools, a guide or how-to that names tools, a perk or deal site, a directory, or a page that names the sponsor without a link (a **mention**). It belongs to the workspace, not to an account, like a switcher found on a competitor community (ADR 0011). From now on Stepradar keeps signals and backlinks and drafts for both; that is how ADR 0008 decision 1's "nothing else" reads. A backlink is no signal: it shows readers, not a customer. "Placement" was the first name and is not used, being one suffix from place (`placeOf`).
2. **Found in Google's results, never under the operator's Google account.** The workspace keeps its **backlink searches**, what it looks up in Google's results. Claude proposes them from the product, its website and the product profile, and the operator edits them before they are saved, as an account's searches are (ADR 0013, amendment). They reach past the product's own category to where its customers are: the tools they use beside it and the jobs they do, each in the shapes that find pages a product is named on ("best … for …", "… alternatives", "… tools", "how to …", "perks for …"), and the sponsor's name outside its own site. Nothing about one product is written into code. A **backlink pass** runs once a week, or when the operator asks (Find backlinks), for up to 10 searches, the ones asked longest ago first. It reads each search's first results page in order (link, title, snippet, the date shown) and nothing else: no result is opened, and no ad, AI Overview or video is read. No search is made signed in to the operator's Google account. The pass asks the extension one `search_google` request; the extension opens an incognito window, minimized, which carries none of the operator's sign-ins or cookies, opens each search's first results page there (`hl=en`) three to five seconds apart, reads it, and closes the window once the request is answered. The operator allows the extension in incognito once, in `chrome://extensions`. Until they do, the request fails with "Allow Stepradar in Incognito in chrome://extensions" and the inbox shows it as a blocker; the extension never searches in a normal window instead. If Google first shows a signed-out visitor a consent page, the extension answers it with Reject all, the choice that keeps the fewest cookies, never Accept all. Google's check for unusual traffic fails the request with "Google asked to check this Chrome: search once on google.com yourself", and Stepradar never answers the check.
3. **Ranked by what was measured.** Each result keeps the best position Google gave it, and for which search. Only the first page is read. Each new domain is looked up once on Tranco, one a second, and its **traffic rank** kept for 30 days, or that it is outside the million. A backlink shows both as measured ("#3 on Google for 'best form builder for accountants'", "Tranco #20,814" or "outside Tranco's top million"). No rating is derived from them, and Claude never guesses one. This reads the operator's "predict from Google search rank" narrowly: the position is shown as it is, not turned into a number like Domain Rating. Claude's fit only lets a page in (decision 4). Backlinks are listed, and a pass picks the ones it keeps, by Google's position, the best first, then by the traffic rank, a domain outside the million last.
4. **Read as a visitor, then by the session.** A result on the sponsor's own site, on a platform the listener reads (reddit.com, x.com, linkedin.com, an account's forum) or on a video site is passed over by rule. The backend reads each other new result as ADR 0011 reads a competitor community: only where the site's robots.txt lets every visitor read, under Stepradar's User-Agent, a page every three seconds. Each page goes to the session in one ask (`readBacklink`), its text cut to a length and tagged as data. The ask reads:
   - what kind of page it is;
   - whether a competitor of the sponsor owns it (a competitor's own page never lists a rival, so it is passed over);
   - how likely its readers are to need the sponsor (a fit from 0 to 1);
   - where the sponsor would sit (a section, a step, an entry);
   - the competitors it names, and whether it names the sponsor and links it;
   - when it was last updated, and whether it says it earns commissions.

   A page is kept as a backlink at a fit of 0.6 or more, not owned by a competitor and not yet linking the sponsor, at most 5 a pass, picked in decision 3's order. Once one is kept, code reads how to reach its site from the page and from up to three pages it links as contact, about, write for us or advertise: the addresses the site publishes (`mailto:`), its contact forms and those pages' links. Never an address guessed from a name, and never one from a finder. Every result read is remembered by its link for 90 days with what became of it, so a pass reads only what is new. These numbers are first values, not measured.
5. **A message, sent by the operator.** The workspace keeps its **affiliate program**, optional, as the program itself states it:
   - the page where a site signs up;
   - the commission with its tiers, plan and window, never shortened to its best rate, since a message offers it as stored;
   - what someone who signs up through the link gets, if anything (a discount);
   - the domain its links go through, only when that is not the sponsor's own (an affiliate network's).

   It stays empty until the operator gives the page and the commission. On a backlink the operator asks for a message and picks the account it is written as, as ADR 0011 decision 4 does for a switcher with no account, so the account's tone, rules, facts and affiliation line hold. The writer:
   - opens with the page and where the sponsor would sit;
   - says in a sentence what the sponsor does for that page's readers, and that the writer builds it;
   - offers the affiliate program's commission as stored, and to a perk or deal site what its readers would get;
   - asks for nothing else in return: no link exchange and no paid followed link, which search engines' spam policies count as link spam;
   - claims no customers, users, traffic or results, since Stepradar has none on hand;
   - says nothing against a competitor;
   - carries the sponsor's site and, when an affiliate program is stored, its signup page, and no other link.

   A self-serve directory (a submit form, a listing anyone can add) gets no message: the backlink says to submit the sponsor there. Stepradar sends nothing and fills in no form.
6. **Live is read, not claimed.** A backlink's status is one of:
   - **new**: waiting for the operator;
   - **contacted**: they wrote to the site or submitted the sponsor, and by which route;
   - **live**: a later read found the page naming the sponsor, and records which: linked (to the sponsor's domain, or to the affiliate program's link domain, with the link's `rel`: followed, `nofollow`, `sponsored` or `ugc`) or a mention with no link;
   - **let go**: by the operator, with neither a link nor a mention eight weeks after it was contacted, or because the site said no (decision 8).

   A contacted backlink's page is read again once a week for those eight weeks, for the sponsor's name and for a link. A live backlink that later loses its link or its mention is not followed.
7. **In the inbox and on a Backlinks page.** New backlinks wait in the inbox after the switchers, best first, and never go stale. A backlink pass is no job, since a job works for one account. Like a competitor community's pass (ADR 0011, decision 5), its last outcome stays on the workspace, a failed pass is a red blocker with Retry, and a pass does not start while no session listens. A Backlinks page lists every backlink by status, with what Google and Tranco said, Find backlinks, the backlink searches and the affiliate program.
8. **No spam** (the operator, 2026-12-04). Stepradar drafts outreach a site's editor would answer, and never at volume:
   - **Only where a listing is natural.** A page is kept only as a list of tools, a guide that names tools, a perk or deal site, a directory, or a mention. A page or a contact page that says the site takes no submissions, guest posts or link requests is passed over, and its domain is remembered as closed.
   - **One message per site.** A domain contacted once is not kept again for a year, and no follow-up is drafted. A site that says no, or asks not to be written to, is let go with **said no**, and its domain is never kept again.
   - **A weekly budget.** The writer drafts at most 5 messages in any seven days (a first value). Past it, Draft a message says when the next one opens.
   - **Written for one page, and judged.** The judge reads each message as that site's editor would: it names the page and where the sponsor would sit, says what the sponsor does for those readers, and reads like one person writing to one site. A message that fails goes back to the writer once with the judge's fix; a second miss leaves the backlink with no message and the judge's reason. A message too close to any earlier one (shared `similarity.ts`) is written again.
   - **A way to say no.** Every message ends with one plain line: if they would rather not hear about it, they can say so and will not be written to again.
   - **Plain, from the operator.** Plain text the operator sends from their own mailbox, one site at a time: no tracking, no attachment, no sequence, and only the addresses the site publishes for contact.
9. **Protocol 7.** `search_google` needs an extension that knows it; its manifest reads `www.google.com` and lets it open an incognito window.

## The operator's answers, 2026-12-04

- **Not under their Google account.** The Chrome the extension runs in is signed in to Google (read that day: google.com showed an account button, not Sign in). Of Google in an incognito window, Startpage and the session's own web search, they chose the incognito window, which keeps Google's own order (decision 2). They chose it knowing Google's terms forbid automated queries; no account is at stake there, but Google may show its check to their address.
- **Tranco is accepted**, with Cloudflare Radar's CC BY-NC 4.0 part, for a commercial product's marketing (decision 3).
- **The term is backlink**, and a mention counts: a page that names the sponsor without a link is one kind of backlink, and live when it appears after the message (decisions 1 and 6).
- **The affiliate program is Formstep's own**, as formstep.io/affiliate/ states it (Context).

## Consequences

- **This revises PRODUCT.md principles 4 and 6.** Reach still decides nothing about a thread (ADR 0007, decision 4); a backlink that fits is ordered by what Google and Tranco measured. PRODUCT.md and CLAUDE.md say so once backlinks ship.
- **A message is cold email** to an address the site publishes, sent by the operator from their own address, under the rules where they and the site are (GDPR, CAN-SPAM). Decision 8 keeps it to one per site a year, with a way to say no and no guessed address. An affiliate link is the site's to mark `rel="sponsored"`.
- **ADR 0011's robots consequence carries over.** A page's text goes to the operator's Claude session, on sites whose robots.txt may turn AI crawlers away by name while letting every visitor read. Stepradar does not crawl, index or train on it, and keeps only what it keeps as a backlink.
- **A position is a trend.** Signed out, Google still orders results by the visitor's country, and a language parameter fixes only the language. Read it like Reddit's fuzzed scores.
- **The evidence is one query, signed in, which the operator then ruled out.** No incognito results page has been read. Building the search starts by reading one in the operator's Chrome: what a signed-out visitor sees first (a consent page or none), whether the results keep the structure read signed in (`#rso`, `a:has(h3)`), and whether a minimized incognito window draws them. The first live pass proves whether ten searches in a row meet the check, or says why it read nothing, as ADR 0013's first sweep did. A results page the reader does not recognize fails the pass, never reads as no results.
- **An incognito window keeps nothing between passes**, so a consent page, if Google shows one, is answered again each pass.
- **Cost.** Each pass is up to 10 results pages, up to 100 page reads (fewer as results repeat across searches), one ask of the session per new page read, and up to three contact pages per backlink kept.
- **Fewer backlinks.** Decision 8 trades reach for answers: a site gets one message, and a week gets five.
- **Left for later**: the pages an AI Overview cites; broken links on a found page, offered with the sponsor as the replacement; writers' requests for an expert's quote. A follow-up is not planned (decision 8).

## Amendment, 2026-12-05: a result's address is read by following its Google link

Read on 2026-12-05 in the operator's Chrome, in an incognito window, for `best form builder for accountants` with `hl=en` on the All tab, by a script the operator ran in its console:

- No check for unusual traffic. The structure read signed in holds: the results under `#rso`, each a link holding an `h3`, the next page `a#pnnext`, a date in some snippets.
- Each result's link is `/goto?url=<encoded>&gsessionid=…`, the same in its `ping`, and hovering it changes nothing. The page shows the result's host and a breadcrumb in its `cite` (`https://zapier.com › App picks › Best apps`), not its address. A full address stood in a data blob inside an HTML comment for 3 of the 7 results, and nowhere in the page for the other 4.
- `/goto` answers a fetch from the page with a redirect the page cannot read (`opaqueredirect`): the address is in the redirect alone.
- Whether a consent page meets a first visit was not established, since the window had been used before the read.

Decisions 2 and 4 read a result's link from the page; signed out, the page has none. Of following `/goto`, Startpage and the session's own web search, the operator chose following `/goto` (2026-12-05), which keeps Google's order. Decisions 2 and 4 are amended:

- **A result is read as shown**: its title, its host from the `cite`, its breadcrumb, its snippet, the date shown, its position, and its `/goto` link. Still nothing is opened.
- **The rules that need only the host come first.** A result on the sponsor's own site, on a platform the listener reads or a video site, or on a domain closed, contacted in the last year or that said no, is passed over before anything more is asked; the domain's traffic rank is looked up then. A result the pass remembers, by its host and title, is not asked again.
- **Each result left is resolved in the incognito window.** The extension follows its `/goto` only as far as the redirect, reads the address the redirect names, and never loads the page there. That address is the result's link from then on, and the backend reads the page as decision 4 says. A `/goto` that names no address fails that result, said in the pass's outcome; Google's check fails the pass, as decision 2 says.
- **Every result read is remembered** by its host and title until it is resolved, then by its link, for 90 days.

Consequences:

- **More requests to Google.** Each result resolved is one more request, which Google may count as a click, on top of the ten results pages. The first live pass shows whether the check comes sooner, as decision 2's first pass was to show for the pages alone.
- **The operator's sign-in stays out.** The extension's background runs in the operator's normal profile, which is signed in to Google. Whether it can follow `/goto` there without that account's cookies, or only from the incognito tab, is the first thing building it tests; if neither works without the account, the route is decided again, never taken signed in.

## Amendment, 2026-12-05: what a pass reads, keeps and remembers, as built

Built against the operator's first incognito search (77 results for 10 backlink searches, 49 with an address) and run on it twice without keeping anything, then once keeping. Decisions 3, 4, 6 and 8 are amended where the build departs from them; the numbers stay first values.

- **A pass reads at most 15 pages, five to an ask.** Decision 4 asks the session once per page. Up to 100 pages a pass, an ask each, does not fit one action's time; the session reads five pages in one ask, each tagged as data, and the pass stops at 15 pages read, five kept, or when too little time is left for an ask. The first full run read 13 pages and kept 4 in 140 seconds, Tranco's lookups included. What a pass leaves is read by the next one, since nothing remembers it.
- **One backlink per domain a pass**, and a domain with a backlink new, contacted within the year or that said no is passed over by host, so decision 8's one message per site holds before anything is read.
- **A rival is a direct alternative.** Asked whether the owner "sells a rival", the session passed over ten of 15 pages, among them practice-management suites whose guides list single-job tools. The ask now names the profile's competitors and a product whose main job is the sponsor's, for the same buyers; a suite with that job as one feature among many is adjacent and read for fit. Rerun on the same pages, it kept four and still passed over the direct alternatives.
- **A mention is kept whatever its fit.** A page that names the sponsor without a link (its own listing on a directory, often) was read at a fit of 0.1 to 0.3, since it is about the sponsor rather than its readers' job. Its readers already read the sponsor's name; it is kept, to ask for the link.
- **What is remembered.** A page not read for now (no answer, 429, a server error, a robots.txt that does not answer) is left unremembered, for the next pass; a page robots.txt turns away, gone, not a page, or with almost no text without JavaScript is remembered for 90 days, as decision 4 says. Domains that say they take no submissions are kept on the workspace as closed (decision 8), never forgotten.
- **Contact.** A form on the page itself is not taken as its contact (a comment form is the usual one); only a linked contact, write-for-us, submit, advertise or about page's form is, with the addresses any of them publishes.
- **The message.** The judge is told the affiliate program the writer was told to offer, so offering it as stored never reads as paying for the link; two messages are compared with what every message carries as written (the affiliation line, the commission, the offer, the line to say no) left out. The line to say no is added by code, as written, after the writer's text.
- **Live is not built yet.** The statuses are new, contacted, let go and said no; live comes with decision 6's weekly read.
