# Stepradar

The ubiquitous language of Stepradar. Stepradar finds the people who may become customers of the operator's product, the sponsor, and drafts what to say to them: it listens on Reddit and product forums for the threads where someone has the problem the sponsor solves, and for people stuck with one of its competitors, whom it also looks for on that competitor's own help forum, drafts a reply a judge has read, in the account's tone, and the operator posts it from their own account: by hand, or on Reddit with Submit, which has Stepradar's extension post it as they approved it (ADR 0009). Stepradar then finds what went out, reads the comments under it and drafts their answers, and lists what waits in the inbox (ADR 0008). It thinks with the operator's own Claude session (ADR 0010).

This file is a glossary only: it defines what each term _is_, not how it is implemented. When several words exist for one concept, the canonical word is the heading and the rejected ones are listed under _Avoid_.

## People

**Operator**:
The person who owns a Stepradar workspace, adds their own accounts, posts the drafts they like, and does the few things only a human can (run a Claude Code session, add the extension, post on a forum). Anyone who runs Stepradar for their own product; no login yet, one workspace per backend.
_Avoid_: user (ambiguous with the readers), admin, owner.

**Workspace**:
One operator's Stepradar: the sponsor with its product profile and the accounts. One per install today.
_Avoid_: tenant, organization, project, team.

**Reader**:
Someone who reads a thread on a platform, and the operator's reply in it. A reader who has the problem the sponsor solves is a customer.
_Avoid_: viewer, audience (fine for the group, not the individual), lead; never the bare word for the software that reads a platform (that is the platform reader).

**Customer**:
Someone who has the problem the sponsor solves now and may come to use it: the author of a thread, or one of its readers. Nobody has signed up yet when Stepradar finds them; whether one does is the sponsor's own analytics' to say.
_Avoid_: buyer, lead, prospect (that is an organization, ADR 0020), user, possible customer (fine in copy).

**Sponsor**:
The product the operator builds and promotes, set up on the first run (**Setup**) and kept on the workspace: its name, its website, and its **pitch** (what it does, in one sentence the writer says in its own words, never as an ad read). A draft either names the sponsor, with the affiliation line, or leaves it out so the account helps on its own. The demo seed's sponsor is Formstep.
_Avoid_: client, advertiser, brand.

**Product profile**:
What a search asks for, kept on the workspace beside the sponsor's pitch: the sponsor's **competitors** (other products that do the same job, by name) and its **search terms** (what people call what it does, one to three words each). A thread rarely says a pitch's words, so a search asks for both with the sponsor's own name, in a query of its own with its own limit. The writer proposes both from the product and its website, read once and never stored; the operator edits them, and either list may stay empty. A platform or tool the sponsor plugs into is no competitor: a thread there names it every time. The classifier does not read the profile: it knows a competitor's thread from the pitch.
_Avoid_: profile on its own (an account's profile is its page on its platform), keywords, ICP, lead.

**Searches**:
What a Reddit account asks of Reddit's search, a few each hourly sweep in turn: the sponsor's name always, then the product profile's queries (each competitor as someone leaving it, each search term), or the account's own, written in Reddit's search words (quotes, OR) and asked as written. Claude proposes them from the product, its website, the account's niche and what each search read and found; the operator edits them before they are saved, and can go back to the product profile's. A forum account searches by the product profile.
_Avoid_: keywords, queries (fine in code), filters.

## Accounts

**Account**:
One of the operator's own accounts on one platform: its platform, its handle, its niche, its tone, its communities, its affiliation line and its reply budget. An account owns its replies, the switchers its listener finds, its comments and its memory. The operator adds as many as they have, several on one platform if they like. It shows as its platform's logo and its handle.
_Avoid_: persona, profile, bot, channel (fine casually for a platform account, never as the term).

**Platform**:
Where an account lives: `reddit` or `forum`. Each has its own platform reader. Reddit is read only through Stepradar's extension, in the operator's signed-in Chrome. Hacker News (ADR 0010), X and LinkedIn (ADR 0023) are no platforms.
_Avoid_: network, site, channel.

**Forum**:
A product's community forum, such as the n8n Community, where an account is the operator's username: the `forum` platform. Every forum is its own site, so a forum account names its forum, and its links and its handle are read against that forum: one username on two forums is two accounts. A forum on Discourse or on Gainsight inSided (the Zapier Community) is read the way any visitor reads it, and only where its robots.txt lets every visitor read: on inSided its new topics, never a search by words, and not the account's own posts, so the operator gives the link to what they posted there. A forum on other software is run by hand. A forum's categories are its communities.
_Avoid_: board, community (that is one of its categories), Discourse (that is the software).

**Place**:
An account's platform, and for a forum account its one forum: Reddit, the n8n Community. A place holds the communities the account takes part in, and two accounts share a place when they are on one platform, and on forums on the same forum.
_Avoid_: site, host (fine as the mechanism), venue, network.

**Setup**:
The first run (`/setup`), one step at a time, each checked before the next: Claude Code (the plugin and a listening session), the product, the Chrome extension (for Reddit), the first account, where it listens, and a first listen, which ends on its first draft in the inbox, or says why none came yet. "Add account" in the sidebar runs the account steps again, with the extension's for an account on Reddit while it was never seen.
_Avoid_: wizard (fine in casual talk, never in copy), onboarding (that was the persona roster), signup.

**Agent**:
A worker of the workspace with one role, serving every account. Three agents take jobs: the **researcher** listens for threads worth answering and reads the comments under the operator's posted items; the **writer** turns a heard thread or a comment into a reply draft, and drafts a message to a switcher when the operator asks; the **analyst** matches what the operator posted by hand on a forum. Within the writer's job the **judge** reads each written reply as the thread's author would before it waits for the operator (Judgment). Their thinking is done by the session.
_Avoid_: bot, assistant, sub-agent, worker (fine in copy; never as the term).

**Session**:
The operator's own Claude Code session, with Stepradar's plugin, while it listens (`/stepradar:listen`): it classifies, writes and judges for Stepradar on the operator's subscription (ADR 0010). While no session listens, heard threads wait; nothing falls back to an API key.
_Avoid_: agent (that is a role), bot, model (fine casually), Claude (fine in copy).

**Niche**:
What an account talks about and who it talks to, in its readers' words ("n8n workflows for agencies, for the people who run them"), never the sponsor's name. A comment under the account's item is read against the niche.
_Avoid_: topic, vertical, market, audience (part of the niche).

**Tone**:
How an account sounds: who it is and how it speaks, in a few words or a paragraph the operator sets ("dry, direct; a builder who has shipped n8n flows for agencies"). The writer writes in it, beside the last replies the account posted. Something the account must never say belongs in a rule.
_Avoid_: voice, bible (both folded into the tone), persona, style, mood, system prompt.

**Affiliation line**:
How an account says that the operator builds the sponsor ("I'm building Formstep, so take this with salt"), set once per account. Every draft that names the sponsor carries it where it first names the sponsor.
_Avoid_: disclaimer, disclosure (fine for the practice), bio.

**Sponsor dial**:
The share of an account's replies over a rolling seven days, posted or waiting, that may name the sponsor unasked: one tenth, the same for every account, with no field to set. An answer to a thread that names the sponsor, and a reply the operator asked for, are left out of it. Most replies help without the sponsor, so the account earns attention by being useful.
_Avoid_: ad ratio, promo rate, mention rate.

**Reply budget**:
How many reply drafts the writer prepares for an account a day, 0 to 20 (5 by default), counted from midnight on the operator's computer. Zero turns the listener off for the account. It budgets the operator's attention, not the platform's limits.
_Avoid_: quota, limit (fine casually), rate limit.

## Drafts

**Draft**:
Text the writer wrote for the operator to post or send: a reply, in the account's tone, as full text marked "rewrite it in your words", since many communities remove text that reads machine-written; or a message to a switcher or to a backlink's site (ADR 0014). A draft waits for the operator, who opens the thread, copies it or rewrites it, and posts it by hand, presses Submit on Reddit, or skips it. Stepradar posts a draft only on Submit, as the operator approved it.
_Avoid_: suggestion, template, script (that was the video's spoken text).

**Submit**:
The operator's approval of a Reddit draft, one click per reply: Stepradar's extension posts exactly the text they approved, as a comment from their own account, and reads it back (ADR 0009). The disclosure rules hold on the text as edited, a community takes a few replies a day from an account, and only the studio holding the studio key can submit.
_Avoid_: publish, auto-post, send.

**Judgment**:
The judge's reading of a written reply before the operator sees it, as the thread's author and the place's regulars would read it: whether it answers what the thread asks, adds something the discussion does not hold, and claims nothing a careful practitioner would not stand behind. A reply that fails goes back to the writer once with the judge's fix; a second miss passes on the thread with the judge's reason, unless the operator asked for the reply, which is kept with the judge's doubt said. A reply that passes carries one sentence on what it adds.
_Avoid_: score, rating, review, critique.

**Reply**:
A draft answer to someone else's post or comment, from the thread the listener heard or the comment someone left under the operator's own item, to what went out: the thread and the parent it answers, its community, where it came from (the listener's search, a comment, or a dropped thread the operator wanted all the same), the draft, what the judge found it adds, and once posted the operator's own text and its URL. Its status is one of **heard** (being written), **draft** (waiting for the operator), **posted** (final: whether someone answered it shows as comments under it) or **skipped** (with the reason: the writer or the judge passed, a rule covers it, the operator skipped it and why, or the draft went stale with its thread). On a found thread the listener kept, the writer passes only where a rule forbids an answer or the author settled their question (accepted an answer, said it is solved); a thread that weighs options without choosing is still open. The operator can ask for a reply the writer or the judge passed on (**draft anyway**): it is heard again as one they asked for, and written whatever the judge thinks, with its doubt said.
_Avoid_: comment (that is someone's answer to the operator), engagement (the whole practice), interaction, response; turned down, rejected, dismissed (the operator skips a draft, the writer and the judge pass on a thread, the classifier drops one).

**Fit**:
The classifier's read of a heard thread for one account (ADR 0007): on a found thread, whether its author or its readers have the problem the sponsor solves now; on what is said to the account, whether it is on the niche. Then what its author wants, whether an answer would add something, and a score from 0 to 1 for how likely the author is to need the sponsor. A found thread is kept only when its author asks, asks for a recommendation or complains, at `REPLY_FIT_MIN` or above; a comment under the account's item and a dropped thread the operator wants all the same are answered whatever they score.
_Avoid_: relevance, match (that is finding what the operator posted), rank.

**Discussion** (of a thread):
The other posts of the thread a reply joins, as the platform reader read them for the writer: on a forum just before the writer writes, on Reddit the first comments the extension read with the post. The answers it already has, the accepted one marked. The reply keeps what the writer was shown; the writer repeats none of it, and the judge and the brief read the draft against it.
_Avoid_: context, history, comments (those are answers to the operator).

**Brief**:
Claude's read of a reply draft for the operator before they post it (ADR 0012): what the post asks, what its discussion already says, what the community's rules allow and whether the sponsor may be named, a call (post it, post it without naming the sponsor, ask a question first, or skip it) with why, two or three alternative replies with the one it recommends, and a few lines to mind before posting. The writer asks for one as it writes a draft to a found thread; the operator asks again on their edited draft. It never changes the draft. In code, the `*Brief` inputs of the language model (a reply brief, a classify brief) are prompts, not this.
_Avoid_: summary (that is one part of it), analysis, report, review, critique.

**Draft chat**:
The operator talking with Claude about one reply draft that waits, to improve it or to ask about it (ADR 0012): each message is answered by the session, which may ask questions back or propose a revised draft that the operator uses or not. It reaches no other draft, keeps nothing for the writer, and never posts.
_Avoid_: chat on its own (the old chat that made directives is gone, ADR 0008), conversation (a thread is someone else's), assistant, message (that is a switcher's).

**Match**:
Finding the operator's real forum post that came from a reply draft they posted by hand, in the account's own recent activity on the forum, or from the link they pasted. A reply matches by its parent and by being posted after the draft was written, and the closest text only breaks a tie. An item the operator posted without a draft is kept too. A reply posted with Submit needs no match: Stepradar knows its link.
_Avoid_: verify, detect, sync, confirm.

**Item**:
One thing an account put out on its platform, a comment or a submission alike: a posted reply, or what the operator posted without a draft. Comments gather under an item.
_Avoid_: post (that is one message in someone else's thread), publication, activity (fine for the platform's list of them), tweet.

## Listening

**Thread**:
Someone else's post on a platform with the answers under it: a Reddit post and its comments, a forum topic. A reply joins a thread. A **found thread** is one the listener found itself; the others were said to the account (a comment under its item).
_Avoid_: found as a status (a found thread's reply is heard, draft, posted or skipped), topic, story, submission (each platform's own word, fine when naming that platform's thing), conversation, post (that is one message in it).

**Community**:
Where an account takes part: a subreddit, or a forum's category. A community has its **rules** (a subreddit's rules, a forum's guidelines with its category's description), read when the listener first meets it and again every week, and whether they allow self-promotion. On Reddit the listener sweeps only the subreddits the operator lists, and its search may find a thread in any other, whose rules it reads the same way; on a forum half of each sweep keeps to the categories it met. The account's page says what the listener read and kept in each community over the last 30 days. A removal or a ban shows in no platform reader, so it is the operator's to tell.
_Avoid_: group, channel, sub (fine casually); forum names the platform, not one of its categories.

**Listener**:
The researcher's sweep, every hour, of an account's communities for threads with a customer in them: on Reddit, the newest posts of each listed subreddit and a search of Reddit for the product profile's words, read by the extension; on a forum on Discourse, its new topics and a search for the sponsor's name and the words of the product profile; on a forum on inSided, its new topics only. The classifier reads each thread (Fit), with its first comments where the extension read them, with the account's last threads the operator posted a reply to, or skipped as not a customer, as examples; at most three found threads a sweep are kept, and none is heard twice. A found thread the classifier drops is remembered (Dropped thread), so a sweep reads only what is new.
_Avoid_: monitor, scraper, crawler, social listening (fine casually).

**Switcher**:
Someone found stuck with one of the sponsor's competitors: they use it and are stuck, unhappy or working around a limit of it, whatever their post asks for, in words of their post the classifier quotes. The listener finds them in a thread: its author, or someone who said so in a comment under it, by their own handle and words. A post that offers or seeks work never holds one. A competitor community's pass finds them asking that competitor for help, by the name the site shows, under a stricter bar: a limit the sponsor lifts, never a how-to, a bug or a billing question; such a switcher belongs to no account. Kept apart from the replies, with the competitor, what they are stuck on and their words, and listed in the inbox for the operator to write to by hand: from the person's page, or wherever the operator finds them. The writer drafts a message only when the operator asks, after the writing guide: in the tone of the account that found them or, for one found with no account, as the operator themselves (ADR 0016), and Stepradar sends nothing. The operator marks each **contacted** or **lets them go** (ADR 0007, ADR 0011).
_Avoid_: lead, prospect (that is an organization, ADR 0020), opportunity, churn risk; dismissed, skipped (a switcher is let go).

**Competitor community**:
A competitor's own help forum, such as Jotform's answers or the Typeform Community, which Stepradar reads only for switchers (ADR 0011): tied to one competitor of the product profile, read every four hours, its newest questions each once, with no account of the operator's there, and never answered. The operator turns each on in Settings, which says when it was last read and what it read and kept over 30 days.
_Avoid_: source, competitor forum (fine in copy), place (that is an account's), community on its own (that is where an account takes part).

**Signal**:
What Stepradar keeps because it shows a customer: a found thread the listener keeps, answered by a judged reply (while its reply is being written the thread is **heard**), or a switcher. Stepradar keeps nothing else as a signal (ADR 0008). A backlink is kept beside the signals, not as one (ADR 0014).
_Avoid_: customer (that is the person in it), lead, opportunity, trend, insight, mention (that is a page naming the sponsor, a kind of backlink).

**Ranked thread**:
A Reddit thread Google shows on its first page for a backlink search, or that the newest AI answer for an AI question cites, however old it is (ADR 0018). The people who search Google for the same need keep arriving at it long after its author asked, so it is answered for them. Each is kept for good and read once by the extension, whole and with whether it still takes replies (an archived or locked thread does not), for the Reddit account that listens in its subreddit, or the only one. The listener hears one that takes replies like a found thread and keeps a draft for a week from then; a reply to it may name the sponsor outside the sponsor dial, and it is written first, outside the reply budget. It is never a switcher, never a dropped thread and counts for no community or search.
_Avoid_: old thread, evergreen thread, SEO thread, necro (Reddit's word for answering one, fine casually).

**Dropped thread**:
A found thread the classifier read and kept no reply for, with why ("no customer: …"). The listener remembers it for a day past its sweep's freshness, so it is read and judged once, not every hour. The account's page lists the last week's dropped threads with why, and the operator can draft a reply anyway, which the classifier then reads as an example once the reply is posted or skipped. Only the classifier's drop is remembered: a thread held back by rules not yet read or by a sweep's limit, and a comment are read again.
_Avoid_: rejected, filtered, ignored, discarded.

## Comments

**Comment**:
Someone's answer under one of the account's items, a posted reply or one posted without a draft. Its status is one of **new**, **answered** (the operator's reply under it went out) or **let go** (by the operator, or because no answer reached it in time). Every new comment gets a drafted answer, a reply that came from a comment. On Reddit the extension reads the comments under the operator's replies.
_Avoid_: reply (that is the operator's), message, response, feedback; dismissed, skipped (a comment is let go).

## Backlinks

ADR 0014. Built: the backlink searches and the affiliate program, the backlink pass (weekly, and by hand with Find backlinks), round-ups first, the backlinks list with contacted, live, lost, let go and said no, the messages (the first, the follow-up, asking back, an answer), site answers, the live check and the outreach numbers, on the Backlinks page; backlinks that wait on the operator come in the inbox after everything else, and a failed pass is a blocker with Retry. The operator also adds a page an AI answer cites (ADR 0024). Decided, not built yet (ADR 0024): a backlink they mark won, live pages read weekly, and lessons.

**Backlink**:
A page on someone else's site whose readers may need the sponsor, where the sponsor could be named and linked: a list of tools, a guide that names tools, a perk or deal site, a directory, or a page that names the sponsor without a link (a **mention**). It belongs to the workspace, not to an account. Claude's fit says whether its readers may need the sponsor, and lets it in; a page whose owner sells a rival, or a suite with the sponsor's job as one feature (unless it names the sponsor already), is passed over, with its domain unless many people's sites share it (ADR 0019). A page the operator adds from an AI answer is kept all the same, whatever kind of page it is, with a warning that says why a pass would have passed it over (ADR 0024). An **independent site**, whose owner sells no software, comes first, one that earns commissions before the rest while there is an affiliate program to offer; then Google's position for a backlink search and the domain's traffic rank order the ones it lets in. A writer's site on a hosting domain (`ada.substack.com`) is a site of its own. Its status is **new**, **contacted** (the operator wrote to the site or submitted the sponsor, and by which route), **live** (the **live check**, a read of a contacted backlink's page each week for eight weeks, found the sponsor there: linked, with the link's `rel`, or a mention; a backlink kept as a mention goes live only on a link; a live one is read again each month), **lost** (a monthly read found less than went live: no link or name, or the name where a link was), or **let go** (by the operator, or because the site **said no**, which closes its domain for good; with neither a link nor a mention eight weeks after it was contacted, the live check lets it go). The writer drafts a message to its site when the operator asks, written as the operator themselves after the writing guide, from the page as read just before, with a subject where it starts a thread, naming the affiliate program in one line, judged as the site's editor would read it, ending with a way to say no (ADR 0016): one site a year, at most fifteen messages written cold a week. A self-serve directory gets none. Stepradar sends nothing.
_Avoid_: placement (one suffix from place), prospect (that is an organization that may need the sponsor), lead, target, opportunity, dofollow (say followed).

**Round-up**:
A backlink whose page names one of the product profile's competitors, as code reads its text, or that a backlink search naming one found ("Tally alternatives"). A pass reads round-ups first after the pages an AI Overview cites, and the list and the inbox show them in that order, after the independent sites (ADR 0019), then in Google's and Tranco's order.
_Avoid_: listicle, comparison post (fine in copy).

**Follow-up**:
A further message to someone who has not answered, drafted when the operator asks and sent by them, ending with the way to say no. A backlink's site gets one, a week after they emailed it or wrote through its form with no site answer: never a second, never to a listing they submitted, never after asking back, and it counts in the week's fifteen. A prospect gets up to two, due 4 and 14 days after the first email, which end once the operator marks anything heard or a no, or lets it go, and which stand beside the week's fifteen first emails (ADR 0024).
_Avoid_: reminder, bump, sequence, nudge.

**Site answer**:
What a backlink's site wrote back to the operator, pasted in by them, with what Claude read it as: agreed, a guest post, wants payment, a link exchange, a question, or declined, and a sentence. The writer drafts an answer to it when asked, outside the week's budget and with no line to say no, and it waits until the operator says they sent it; it pays for nothing and links nothing in return, and offers the affiliate program where money was asked. A declined one waits for the operator to mark **said no**.
_Avoid_: response, reply (that is the operator's to a thread), lead.

**Asking back**:
The one message to the site of a **lost** backlink, asking it to put the sponsor back. Written cold and counted. Once the operator sent it, the backlink is contacted again and read each week, and live again only with more than the page had left (a link where the name stayed); a site asked once is let go next time.
_Avoid_: reclaim, recovery, link reclamation (fine in copy).

**Backlink search**:
What the workspace looks up in Google's results for backlinks, never under the operator's Google account, up to ten a week, the ones asked longest ago first. Claude proposes them from the product, its website and the product profile, reaching past the product's category to the tools its customers use beside it and the jobs they do, and aiming at independent reviewers, affiliate sites and directories rather than vendors' blogs (ADR 0019); the operator edits them before they are saved. Only Google's first page is read.
_Avoid_: keywords, queries (fine in code), searches on its own (those are an account's).

**Backlink pass**:
The weekly read of the backlink searches, or the one the operator asks for: the extension reads Google's first results page for each in an incognito window, follows the Google link of each result the rules leave (by its host) as far as the address it redirects to, the backend reads each new page as any visitor reads it, the session reads it for fit, and at most ten are kept. The pages the newest AI answers cite, on sites the rules leave, are read with them and first, then round-ups (ADR 0015, decision 6). A Reddit thread among the results, or cited, is no backlink: it is a ranked thread, and the best placed five not read yet go to the extension to read (ADR 0018). It works for the workspace, so it is no job; its last outcome stays on the workspace.
_Avoid_: crawl, scan, sweep (that is an account's listen).

**Traffic rank**:
A domain's place among the million most visited, as Tranco ranks it, looked up once a month per domain; a domain outside the million has none. It orders backlinks after Google's position, among those Claude's fit lets in, and decides nothing on its own.
_Avoid_: domain rating, DR, domain authority, authority (Ahrefs' and Moz's own measures, which Stepradar does not read).

**Affiliate program**:
The sponsor's offer to a site that sends it customers, kept on the workspace as the program states it: the page where a site signs up, the commission with its tiers, plan and window, what someone who signs up through the link gets (a discount), and the domain its links go through when that is not the sponsor's own. A first message to a backlink's site names it in one line with its signup page and no terms; an answer to a site that asked for money gives its terms as stored, never shortened to its best rate and never made up (ADR 0016); with none stored, a message offers nothing.
_Avoid_: partner program (fine in copy), referral, kickback, deal.

## Prospects

ADR 0020, ADR 0021, ADR 0022. Built: the segment research and the segment chat with their proposed segments, the segments with their prospect searches and results, the pointers on the inbox, the prospect pass (weekly, one segment at a time, and by hand with Find prospects), the people read from the organization's own pages, the message, and the Prospects page; new prospects come in the inbox after the backlinks, and a failed pass is a blocker with Retry. Decided, not built yet (ADR 0024): the follow-ups, people without an address of their own, and lessons.

**Prospect**:
An organization whose own site Google showed for a segment's prospect search, and that the session read as having the problem the sponsor solves: its name, what it does, why it may need the sponsor (a fit from 0 to 1, kept at 0.6 or more), the page that says so with the **evidence** on it, the **approach** to it, and its **contact** with the other **people** its site publishes. It belongs to the workspace and its segment, never to an account, and it is no signal: its work brings the problem, but nobody there said they have it. Its status is **new**, **contacted** (the operator wrote, by email or the site's form; it then keeps what the operator **heard**), **let go**, or **said no**, which closes its domain for backlinks too. The writer drafts one email to it when the operator asks, as the operator themselves after the writing guide, in its segment's language, from its page as read just before, judged as the person it goes to would read it, ending with a way to say no: one organization a year, at most fifteen a week. Stepradar sends nothing and never reads whether they signed up.
_Avoid_: lead, target, account (that is the operator's own), company (fine in copy), customer (that is a person with the problem now), contact on its own (that is who to write to).

**Contact** (of a prospect):
Who a prospect's email goes to, as its own site publishes it: a **person** (name, role and address, from its contact, staff, team or about pages, the first of its **people**), else the organization's published address, else its contact form's page. Code keeps an address only when the pages publish it. A person the site names without one is greeted by name, and the email goes to the organization's published address or its form (ADR 0024). Never an address guessed from a name, never one from a finder.
_Avoid_: decision maker (explee's word, fine in copy), lead, email finder.

**People** (of a prospect):
Up to three people its site publishes whose role touches the work that brings the problem, best first, each with their name, role, address where the site publishes one, the page they were found on and why them, read by the session for the role its segment says to write to (ADR 0021, decision 6). The first is the prospect's contact until the operator picks another before drafting (ADR 0024).
_Avoid_: decision makers, leads, contacts (a prospect has one contact).

**Evidence** (of a prospect):
The words on its page that show the work that brings the problem, copied as the page has them. Code keeps a page as fitting only when its evidence is on the page it read (ADR 0021, decision 5); a prospect kept before that has none.
_Avoid_: proof, quote (fine in copy), signal (that is someone saying they have the problem).

**Approach**:
How to write to it, in a sentence or two. A segment's is how a first email to that kind of organization opens, written by the segment research and edited by the operator; a prospect's is what to open with and what to ask, from what its page says, written by the judge of its pass. The writer reads both as advice and still says only what the page supports.
_Avoid_: pitch (that is the sponsor's), playbook, next step, strategy.

**Segment**:
One kind of organization the sponsor is for: who they are, why they need the sponsor, the language its searches and messages are written in and the country Google is asked from, its prospect searches, and, where it has them, its **signs** (up to four things an organization's page shows when it belongs), **who to write to** (the role that owns the work) and its **approach**. The workspace keeps up to ten; the operator writes one, or keeps a **proposed segment** as it is or edited. Each keeps its last prospect pass, and the judge's likelihood and reason when it came from a proposal; its **results** are counted from its prospects.
_Avoid_: campaign (explee's word), ICP, persona, audience, list, criteria (they are its signs).

**Heard** (of a prospect):
What the operator marks on a prospect they wrote to: it **wrote back**, or it **signed up** (ADR 0022, decision 4). Only the operator marks it, since Stepradar reads no mailbox, and takes it back the same way; a prospect let go keeps it. They said no is a status of its own, not something heard.
_Avoid_: reply (that is a draft answering a thread), response, conversion, outcome, site answer (that is a backlink's).

**Results** (of a segment):
What came of a segment's prospects so far, counted each time they are read and never stored: found, waiting for a message, written to, wrote back (a signup counts as one), signed up, said no. The segment's card says them, and the segment chat and the segment research read them.
_Avoid_: stats, metrics, funnel, conversion rate, performance, score.

**Pointer**:
A line on the inbox that says where the operator's own results point, with the one place to act on it (ADR 0022, decision 5): a segment whose prospects wrote back, the prospects written to over 14 days ago with nothing marked, a segment where eight or more were written to that long ago and none wrote back, or that no segment is kept. Up to three show. Code counts each from the prospects; no model is asked and none is stored.
_Avoid_: focus (that is the browser's), insight, recommendation, tip, next step, strategy, nudge.

**Segment chat**:
The operator's talk with Claude about which kinds of organization to write to, on the Prospects page (ADR 0022, decisions 1 to 3). Each message is one ask of the session, with the product, its website, the kept segments with their results, the proposed segments and the turns before; the answer says what Claude thinks, asks up to three questions back, and proposes up to three segments, which are stored as proposed segments at once. It may revise or drop a proposed segment when asked. One message waits at a time; Start over removes the turns and leaves the proposed segments.
_Avoid_: brainstorm (fine in copy), assistant, copilot, draft chat (that one is bound to a draft).

**Segment research**:
Claude's read of the product for segments (ADR 0021, decision 1): four **explorers** at once, each from one angle (the work the product does, the competitors' customers, its home market, narrow kinds no rival names), then one **judge** that reads every candidate, drops the doubles and the ones a saved segment covers, and gives each a likelihood from 0 to 1 that such an organization becomes a customer, with why. The eight most likely are kept as proposed segments. It runs by itself once, when the workspace has no segments and a session listens, and after that when the operator asks (Research segments).
_Avoid_: market research, ICP discovery, campaign builder.

**Proposed segment**:
A segment the research or the segment chat proposed, with a likelihood and reason, waiting on the Prospects page until the operator keeps it, as it is or edited, or drops it. Nothing is searched for it. A new research replaces the ones an earlier research left, and keeps the chat's (ADR 0022, decision 3).
_Avoid_: suggestion, draft segment, candidate (that is one before the judge read it).

**Prospect search**:
What a segment looks up in Google's results for organizations' own sites, in its language, never under the operator's Google account, up to ten per segment. Only Google's first page is read.
_Avoid_: keywords, queries (fine in code), backlink search (that finds pages to be listed on).

**Prospect pass**:
The weekly read of one segment, the one read longest ago, or of the one the operator asks for (Find prospects): the extension reads Google's first results page for each of its searches in an incognito window, in the segment's language and country, the backend reads each new page as any visitor reads it, twenty at most, four readers at once read them for fit and evidence, a judge reads the ones that fit together and says which to keep and the approach to each, the five with the highest fit are kept, and each kept one's people are read from its own pages. It works for the workspace, so it is no job, and never runs beside a backlink pass or an AI answer pass.
_Avoid_: crawl, scan, sweep, prospecting run.

## Rules and facts

**Memory**:
An account's one list of rules and facts, written by the operator on the account's page. A rule or fact removed is gone. The writer reads them before every reply and every message to a switcher.
_Avoid_: notes, knowledge base, context (that is what one agent run reads), directive.

**Fact**:
Something true the operator tells an account to keep ("readers on r/n8n hate the word 'guys'"), on the account's page.
_Avoid_: note, info, knowledge.

**Rule**:
Something the writer must always or never do, from the operator ("never name a customer"), on the account's page. The writer never breaks one; a heard thread a rule covers is skipped with the rule as its reason.
_Avoid_: constraint, guideline, policy, directive.

**Writing guide**:
The operator's own rules for one kind of draft, for every account: backlink requests, answers to sites, messages to switchers, messages to prospects (ADR 0020), replies and answers to comments. Kept on the workspace, written on the Settings page; a kind the operator wrote none for reads Stepradar's. The writer follows it after everything else its prompt says, which wins where they disagree, and the judge of a message to a backlink's site reads it too (ADR 0016).
_Avoid_: playbook, skill, template, style guide, guideline, prompt.

**Lesson**:
A short sentence on how to write one kind of email, which Claude drew from what the operator changed in its drafts before sending them, or from which emails won (then with its count). Kept for backlink requests, answers to sites and messages to prospects, each under its writing guide, where the operator changes or removes any. The writer follows it from the next draft on; the writing guide wins where they disagree (ADR 0024).
_Avoid_: rule and fact (those are an account's, written by the operator), insight, training, preference, memory.

## Operations

**Inbox**:
The operator's first page: one list of what waits on them across every account, blockers first, then reply drafts, comments and switchers, the one going stale soonest first, with the open item beside the list. Its count is the number of things that wait.
_Avoid_: Today (its old name), dashboard, home, feed.

**Blocker**:
Something only the operator can do before Stepradar can go on, shown at the top of the inbox: no session listening while threads wait, the extension not seen, a Reddit account that listens in no subreddit, a job or a competitor community's read that failed with what to do. A blocker closes by itself once Stepradar sees the step taken.
_Avoid_: checklist item (that was its own page), todo, task, ticket, alert.

**Activity**:
What Stepradar's agents do behind the scenes, beside the inbox and on its own page: what runs now (a job, a read the extension holds, an ask Claude Code answers), what runs next and when, and what ran today, a line per sweep of an account with what it read and whom it kept. It only shows; what the operator must do is a blocker in the inbox. Its Today is the day so far, never the inbox.
_Avoid_: log, history, timeline (fine for its look), jobs (that is one kind of line in it).

**Job**:
One unit of work a cron, an agent or the operator queued: a kind, the account it works for, the role that owns it, and a status (`queued`, `running`, `done`, `failed`). Every job runs on the backend. Jobs are the audit trail of what an account's agents did.
_Avoid_: task, action, run, step.

**Request**:
Work only something outside the backend can do, stored for it to claim once and answer (ADR 0009): the extension reading a subreddit's new posts or the comments under the operator's replies in the operator's Chrome, or posting a reply on Submit; the session classifying, writing or judging. A request waits, is claimed, then is answered with what was read, checked before anything reads it, or failed with why; a claim never answered is handed out again. An answered request is heard by a job, a listen or a comment read, so a Reddit sweep shows where every sweep does.
_Avoid_: task, ticket, message, errand.

**Provider**:
An external capability behind an interface with a mock and a real adapter: `llm` and the `classifier` (both the session in real mode), a **platform reader** per platform, a reader per competitor community, and the `site` (the product's website, read once for a profile proposal). The mode is chosen explicitly per deployment, real on every install and mock for the tests and the demo seed; Stepradar holds no keys (ADR 0010).
_Avoid_: integration, service, plugin, connector.

**Platform reader**:
The provider for one platform, read only: the listener's reads, the account's own activity (for the match), the comments under an item, a community's rules and the discussion a reply joins. On Reddit it is the extension, through requests. A platform reader says which of these it can do; what it cannot do is a manual step the operator sees.
_Avoid_: scraper, client, API (fine as the mechanism).

**Pause**:
The operator's kill switch on an account: nothing listens or drafts for it until it is resumed. Nothing is lost.
_Avoid_: disable, stop, archive, mute.

## AI answers

ADR 0015. Built: the AI questions, the AI answer pass (weekly, and by hand with Ask now) and the AI answers page, which reads as a chat and adds a cited page to the backlinks (ADR 0024); a failed pass is a blocker with Retry. The extension reads Google's AI Overview from protocol 8.

**AI answer**:
What Google's AI Overview tells a signed-out visitor for one AI question, read as shown: its text, whether it names the sponsor and which competitors (read by code from the text, never by Claude), the pages it cites, and when it was read. Google showing no AI Overview is kept as such, never as one that leaves the sponsor out. It is no signal and no backlink: it points to the threads and pages the answers are built from. Each question gets one a week.
_Avoid_: answer on its own (that is a site answer's word), AI Overview (Google's name for its box; fine when saying where it was read), response, ranking, visibility score, share of voice.

**AI question**:
What a customer would ask an AI assistant when they have the problem the sponsor solves, written as a person asks it, not in search words. The workspace keeps up to ten; Claude proposes them from the product, its website and the product profile, and the operator edits them before they are saved.
_Avoid_: prompt, query, keyword, AI search.

**AI answer pass**:
The weekly read of every AI question, or the one the operator asks for (Ask now): the extension reads Google's AI Overview for each in an incognito window, and code reads what it names. It asks nothing of the session, works for the workspace (so it is no job), and never runs beside a backlink pass; its last outcome stays on the workspace.
_Avoid_: scan, check, audit, sweep.

## Screen words

The studio's screens say some things in everyday words where the code keeps the term above (slice 68, 2026-11-27). The glossary terms (account, draft, reply, comment, switcher, community, rule, fact, blocker, inbox) are said as they are.

| In code and docs | On screen |
| --- | --- |
| sweep, listen | look ("Last looked", "Not looked yet") |
| kept (by the classifier) | found ("read 25, found 1") |
| dropped thread | read, nobody found |
| the listener | Stepradar |
| a live backlink; a prospect that signed up | won (ADR 0024; never "deal") |
| the writer, the classifier | Claude |
| niche | Who it talks to |
| affiliation line | How it says you build it |
| rules read; self-promotion allowed, forbidden, unknown | rules checked; can mention your product, can’t mention your product, rules don’t say |

_Avoid_ on screen: sweep, kept, listener, writer, niche, affiliation line, self-promotion.
