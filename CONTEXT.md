# Stepradar

The ubiquitous language of Stepradar. Stepradar finds the people who may become customers of the operator's product, the sponsor, and drafts what to say to them: it listens on Reddit, Hacker News and product forums for the threads where someone has the problem the sponsor solves, and for people stuck with one of its competitors, drafts a reply a judge has read, in the account's voice, and the operator posts it from their own account: by hand, or on Reddit with Submit, which has Stepradar's extension post it as they approved it (ADR 0009). Stepradar then finds what went out, reads the comments under it and drafts their answers, and tells the operator what waits (ADR 0008).

This file is a glossary only: it defines what each term _is_, not how it is implemented. When several words exist for one concept, the canonical word is the heading and the rejected ones are listed under _Avoid_.

## People

**Operator**:
The person who owns a Stepradar workspace, connects their own accounts, posts the drafts they like by hand, and does the few things only a human can (connect an account, set a key, paste a link where a platform has no API). Anyone who runs Stepradar for their own product; no login yet, one workspace per backend.
_Avoid_: user (ambiguous with the readers), admin, owner.

**Workspace**:
One operator's Stepradar: the sponsor with its product profile, the quiet hours and the accounts. One per install today.
_Avoid_: tenant, organization, project, team.

**Reader**:
Someone who reads a thread on a platform, and the operator's reply in it. A reader who has the problem the sponsor solves is a customer.
_Avoid_: viewer, audience (fine for the group, not the individual), lead; never the bare word for the software that reads a platform (that is the platform reader).

**Customer**:
Someone who has the problem the sponsor solves now and may come to use it: the author of a thread, or one of its readers. Nobody has signed up yet when Stepradar finds them; whether one does is the sponsor's own analytics' to say.
_Avoid_: buyer, lead, prospect, user, possible customer (fine in copy, where it names the notification).

**Sponsor**:
The product the operator builds and promotes, set up on the first run (**Setup**) and kept on the workspace: its name, its website, and its **pitch** (what it does, in one sentence the writer says in its own words, never as an ad read). A draft either names the sponsor, with the affiliation line, or leaves it out so the account helps on its own. The demo seed's sponsor is Formstep.
_Avoid_: client, advertiser, brand.

**Product profile**:
What a search asks for, kept on the workspace beside the sponsor's pitch: the sponsor's **competitors** (other products that do the same job, by name) and its **search terms** (what people call what it does, one to three words each). A thread rarely says a pitch's words, so a search asks for both with the sponsor's own name, in a query of its own with its own limit. The writer proposes both from the product and its website, read once and never stored; the operator edits them, and either list may stay empty. A platform or tool the sponsor plugs into is no competitor: a thread there names it every time. The classifier does not read the profile: it knows a competitor's thread from the pitch.
_Avoid_: profile on its own (an account's profile is its page on its platform), keywords, ICP, lead.

## Accounts

**Account**:
One of the operator's own accounts on one platform: its platform, its handle, its niche and audience, its tone and bible, its communities, its affiliation line, its sponsor dial, its reply budget and its voice. An account owns its replies, switchers, comments, history and memory. The operator connects as many as they have, several on one platform if they like. It shows as its platform's logo and its handle.
_Avoid_: persona, profile, bot, channel (fine casually for a platform account, never as the term).

**Platform**:
Where an account lives: `reddit`, `hackernews`, `x`, `linkedin` or `forum`. Each has its own platform reader and its own draft shape.
_Avoid_: network, site, channel.

**Forum**:
A product's community forum, such as the n8n Community, where an account is the operator's username: the `forum` platform. Every forum is its own site, so a forum account names its forum, and its links and its handle are read against that forum: one username on two forums is two accounts. A forum on Discourse is read the way any visitor reads it; a forum on other software, such as the Zapier Community, is run by hand, like LinkedIn. A forum's categories are its communities.
_Avoid_: board, community (that is one of its categories), Discourse (that is the software).

**Place**:
An account's platform, and for a forum account its one forum: Reddit, Hacker News, the n8n Community. A place holds the communities the account takes part in, and two accounts share a place when they are on one platform, and on forums on the same forum.
_Avoid_: site, host (fine as the mechanism), venue, network.

**Connection**:
What lets Stepradar read an account on a platform that needs the operator's permission: on Reddit, the operator's consent through Reddit's own page. A connection can expire or be revoked; then a checklist item asks to connect again. Hacker News, X, LinkedIn and forum accounts need only their handle in v1.
_Avoid_: integration, login, OAuth (fine as the mechanism).

**Setup**:
The first run (`/setup`): what Stepradar does, the product, then the operator's accounts. "Add account" in the sidebar runs the account step again.
_Avoid_: wizard, onboarding (that was the persona roster), signup.

**Agent**:
A worker of the workspace with one role, serving every account. Three agents take jobs: the **researcher** listens for threads worth answering, reads the comments under the operator's posted items and the mentions of the account, and imports the account's own items; the **writer** turns a heard thread or a comment into a reply draft, and drafts a message to a switcher when the operator asks; the **analyst** matches what the operator posted and learns the account's voice. Within the writer's job the **judge** reads each written reply as the thread's author would before it waits for the operator (Judgment). Each role takes jobs from its own queue; an account's page lists its recent jobs, each with what it did or why it did nothing.
_Avoid_: bot, assistant, sub-agent, worker (fine in copy; never as the term, since the Cloudflare Worker is a process).

**Voice**:
How an account writes, learned by the analyst from the account's history: the language, a summary and traits the LLM writes, and the length mix and the emoji and hashtag habits counted from the account's own items. The operator edits the language, summary and traits on the account's voice page. Every reply and message is written in it; until it is learned the writer writes in English in the account's tone.
_Avoid_: style, tone (that is the account's tone), writing style.

**Niche**:
What an account talks about, in its readers' words ("n8n workflows for agencies"), never the sponsor's name; its **audience** is who it talks to. What is said to the account is read against the niche.
_Avoid_: topic, vertical, market.

**Tone**:
How an account sounds, in a few words the operator sets ("dry, direct").
_Avoid_: voice (that is learned from the history), style, mood.

**Bible**:
An account's character in a paragraph: who it is and how it speaks, told at setup and edited by the operator. The writer goes by the tone and the bible until a voice is learned, and reads them beside it after. Something the account must never say belongs in a rule.
_Avoid_: persona, system prompt, guidelines, rules (those the writer never breaks).

**Affiliation line**:
How an account says that the operator builds the sponsor ("I'm building Formstep, so take this with salt"), set once per account. Every draft that names the sponsor carries it where it first names the sponsor.
_Avoid_: disclaimer, disclosure (fine for the practice), bio.

**Sponsor dial**:
The share of an account's replies over a rolling seven days, posted or waiting, that may name the sponsor unasked, as a number from 0 to 1 (0.1 by default). An answer to a thread that names the sponsor, and a reply the operator asked for, are left out of it. Most replies help without the sponsor, so the account earns attention by being useful.
_Avoid_: ad ratio, promo rate, mention rate.

**Reply budget**:
How many reply drafts the writer prepares for an account a day, 0 to 20 (5 by default), counted from local midnight. Zero turns the listener off for the account. It budgets the operator's attention, not the platform's limits.
_Avoid_: quota, limit (fine casually), rate limit.

## Drafts

**Draft**:
Text the writer wrote for the operator to post or send: a reply, in the account's voice and the platform's draft shape, or a message to a switcher. A draft waits for the operator, who opens the thread, copies it or rewrites it, and posts it by hand, presses Submit on Reddit, or skips it. Stepradar posts a draft only on Submit, as the operator approved it.
_Avoid_: suggestion, template, script (that was the video's spoken text).

**Submit**:
The operator's approval of a Reddit draft, one click per reply: Stepradar's extension posts exactly the text they approved, as a comment from their own account, and reads it back (ADR 0009). The disclosure rules hold on the text as edited, a community takes a few replies a day from an account, and only the studio holding the studio key can submit.
_Avoid_: publish, auto-post, send.

**Judgment**:
The judge's reading of a written reply before the operator sees it, as the thread's author and the place's regulars would read it: whether it answers what the thread asks, adds something the discussion does not hold, and claims nothing a careful practitioner would not stand behind. A reply that fails goes back to the writer once with the judge's fix; a second miss passes on the thread with the judge's reason, unless the operator asked for the reply, which is kept with the judge's doubt said. A reply that passes carries one sentence on what it adds.
_Avoid_: score, rating, review, critique.

**Draft shape**:
What a draft looks like on its platform. On X and LinkedIn, ready-to-post text. On Reddit and on a forum, full text marked "rewrite in your words", since many communities remove text that reads machine-written. On Hacker News, at most three talking points with the facts or links to cite, since its moderators remove generated comments; the operator writes the comment.
_Avoid_: format (fine casually), template.

**Reply**:
A draft answer to someone else's post or comment, from the thread the listener heard or the comment someone left under the operator's own item, to what went out: the thread and the parent it answers, its community, where it came from (the listener's search, a mention, a comment, or a thread the operator pasted; a comment the operator picks after it was let go is the comment's answer again), the draft, what the judge found it adds, and once posted the operator's own text and its URL. Its status is one of **unread** (its thread is known only from a search engine's snippet, and waits for the operator's paste), **heard** (being written), **draft** (waiting for the operator), **posted** (final: whether someone answered it shows as comments under it) or **skipped** (with the reason: the writer or the judge passed, a rule covers it, the operator skipped it and why, or the draft went stale with its thread).
_Avoid_: comment (that is someone's answer to the operator), engagement (the whole practice), interaction, response; turned down, rejected, dismissed (the operator skips a draft, the writer and the judge pass on a thread, the classifier drops one).

**Fit**:
The classifier's read of a heard thread for one account (ADR 0007): on a found thread, whether its author or its readers have the problem the sponsor solves now; on what is said to the account, whether it is on the niche. Then what its author wants, whether an answer would add something, and a score from 0 to 1 for how likely the author is to need the sponsor. A found thread is kept only when its author asks, asks for a recommendation or complains, at `REPLY_FIT_MIN` or above; what is said to the account (a comment, a mention, a thread the operator picked) is answered whatever it scores.
_Avoid_: relevance, match (that is finding what the operator posted), rank.

**Discussion** (of a thread):
The other posts of the thread a reply joins, as the platform reader reads them just before the writer writes: the answers it already has, the accepted one marked. The writer repeats none of it, and the judge reads the draft against it.
_Avoid_: context, history, comments (those are answers to the operator).

**Match**:
Finding the operator's real comment that came from a reply draft, in the account's own recent activity, or from the link the operator pasted. A reply matches by its parent and by being posted after the draft was written, and the closest text only breaks a tie. An item the operator posted without a draft is kept too. Where a platform has no API, the pasted link is the match.
_Avoid_: verify, detect, sync, confirm.

**Item**:
One thing an account put out on its platform, a comment or a submission alike: a posted reply, or what the operator posted without a draft. Comments gather under an item.
_Avoid_: post (that is one message in someone else's thread), publication, activity (fine for the platform's list of them), tweet.

**History**:
An account's own items as imported: read through its platform reader, or on X brought in from the operator's archive or pasted. The analyst learns the account's voice from it.
_Avoid_: archive (that is one source of it), timeline, feed, imported posts.

**Edit share**:
How much of a ready-to-post draft the operator changed before posting it, from 0 (posted as written) to 1 (rewrote all of it), measured on X and LinkedIn only. The writer reads it, so drafts move toward what the operator actually posts. On Reddit, forums and Hacker News a rewrite is expected, so there is none.
_Avoid_: diff, edit distance (fine as the mechanism), accuracy.

## Listening

**Thread**:
Someone else's post on a platform with the answers under it: a Reddit post and its comments, a Hacker News story, a forum topic, an X post and its replies. A reply joins a thread. A **found thread** is one the listener found itself, on its platform or through the web search; the others were said to the account (a comment, a mention) or picked by the operator (pasted). A found thread no platform reader reads whole is **unread** until the operator pastes it.
_Avoid_: found as a status (a found thread's reply is unread, heard, draft, posted or skipped), topic, story, submission (each platform's own word, fine when naming that platform's thing), conversation, post (that is one message in it).

**Community**:
Where an account takes part: a subreddit, Hacker News (with its Ask and Show sections), a forum's category, an X topic, a LinkedIn audience. A community has its **rules** (a subreddit's rules, HN's guidelines, a forum's guidelines with its category's description), read when the listener first meets it and again every week, and whether they allow self-promotion. On Reddit and forums half of each sweep keeps to the communities the listener met. A removal or a ban shows in no platform reader, so it is the operator's to tell.
_Avoid_: group, channel, sub (fine casually); forum names the platform, not one of its categories.

**Community finder**:
On the operator's request, from an account's page: the product profile's queries (the sponsor's name, each competitor with "alternative", each search term, at most ten) asked of the web search on Reddit and on the open web, the classifier's read of each thread's title and snippet, and the subreddits and forums ranked by how many customers asked there, with a few of their threads and whether the account listens there already. A count from snippets says where to look, not whom to answer; a subreddit is met by pasting one of its threads, and the web search then keeps this week's Reddit queries to the subreddits met (ADR 0008).
_Avoid_: community discovery, audience research, subreddit finder (fine casually).

**Listener**:
The researcher's sweep, every hour, of an account's communities for threads with a customer in them, on platforms whose platform reader can search (Reddit, Hacker News and forums on Discourse): a forum's new topics, and the sponsor's name and the words of the product profile. The classifier reads each thread (Fit) with the account's last threads the operator posted a reply to, or skipped as not a customer, as examples; at most three found threads a sweep are kept, and none is heard twice. A found thread the classifier drops is remembered (Dropped thread), so a sweep reads only what is new. On X and LinkedIn in v1 the operator pastes a thread instead.
_Avoid_: monitor, scraper, crawler, social listening (fine casually).

**Web search**:
The listener's daily pass through a search engine (Google, through Serper, on the operator's key) within an account's place: Reddit, or a forum's host. It asks a few of the product profile's queries a day in turn (the sponsor's name; each competitor with "alternative", "vs" or "switch from"; each search term), each this week and as it ranks now, so it finds threads where no platform reader searches and threads that rank for what a customer types, however old. A thread a platform reader reads whole (a Discourse topic) is heard like any found thread; one it does not (Reddit without its API) is kept from its title and the engine's snippet as **unread**, and waits three days for the operator to paste the post and its answers: the writer never drafts from a snippet (ADR 0008). A missing key stops only the web search, asked for once on the checklist.
_Avoid_: scraping, SEO tool, Google alerts.

**Switcher**:
Someone the listener found stuck with one of the sponsor's competitors: they use it and are stuck, unhappy or working around a limit of it, whatever their post asks for, in words of their post the classifier quotes. A post that offers or seeks work never holds one. Kept apart from the replies, with the competitor and what they are stuck on, and listed on Today for the operator to write to by hand from the person's page. The writer drafts a message only when the operator asks, and Stepradar sends nothing. The operator marks each **contacted** or **lets them go** (ADR 0007).
_Avoid_: lead, prospect, opportunity, churn risk; dismissed, skipped (a switcher is let go).

**Signal**:
What Stepradar keeps because it shows a customer: a found thread the listener keeps, on its platform or through the web search, answered by a judged reply (while its reply is being written the thread is **heard**; one the web search found that nothing reads whole is **unread** until the operator pastes it), or a switcher. Stepradar keeps nothing else as a signal (ADR 0008).
_Avoid_: customer (that is the person in it), lead, opportunity, trend, insight, mention (that is one origin of a reply).

**Rising thread**:
A thread the listener found and kept that is under two hours old and drew at least five comments at ten or more an hour: a reply now lands while people still read it, so the operator gets a push at once, one a sweep for the fastest, once per thread. None is pushed in the quiet hours: by their end the thread is no longer rising.
_Avoid_: viral, trending, hot.

**Dropped thread**:
A found thread the classifier read and kept no reply for, with why ("no customer: …"). The listener and the web search remember it for as long as their search still looks back to it (a day past a sweep's freshness; thirty days for one the web search found), so it is read and judged once, not every hour. The account's replies page lists the dropped threads with why, and the operator can draft a reply anyway, which the classifier then reads as an example once the reply is posted or skipped. Only the classifier's drop is remembered: a thread held back by rules not yet read or by a sweep's limit, a comment and a mention are read again. Today's lead says how many threads the listeners read, kept and dropped in the last day.
_Avoid_: rejected, filtered, ignored, discarded.

## Comments and notifications

**Comment**:
Someone's answer under one of the account's items, a posted reply or one posted without a draft, or a mention of the account. Its status is one of **new**, **answered** (the operator's reply under it went out) or **let go** (by the operator, or because no answer reached it in time). Every new comment gets a drafted answer, a reply that came from a comment, and a notification.
_Avoid_: reply (that is the operator's), message, response, feedback; dismissed, skipped (a comment is let go).

**Notification**:
A web push to the operator's devices: a comment (several within ten minutes go as one), the morning digest, a rising thread the listener found, or a **possible customer**: a found thread kept at 0.85 or more whose author asks for a recommendation or names the sponsor or one of its competitors, one a sweep, waiting out the quiet hours. The morning digest also counts the threads found on the web that wait for a paste. Each one is logged, and Today's in-app list shows the same, so nothing depends on a push arriving.
_Avoid_: alert, ping, toast (that is in-app UI).

**Morning digest**:
The notification each morning that says only what waits: how many reply drafts are ready, how many switchers wait to be written to and how many comments wait, then the next step those counts do not say. When nothing waits, there is none. It is pushed only: Today's own list leaves it out, since Today says what waits as it is now.
_Avoid_: brief, summary, newsletter.

**Quiet hours**:
The workspace's window in which no notification is pushed; what arrives in it waits in Today's list and goes out as one when the window ends.
_Avoid_: do not disturb, mute, pause (that is an account's kill switch).

## Rules and facts

**Memory**:
An account's one list of rules and facts, written by the operator on the account's page ("Rules and facts"), each active or retired. Nothing is deleted. The writer reads the active rules and facts before every reply and every message to a switcher.
_Avoid_: notes, knowledge base, context (that is what one agent run reads), directive.

**Fact**:
Something true the operator tells an account to keep ("readers on r/n8n hate the word 'guys'"), on the account's Rules and facts page.
_Avoid_: note, info, knowledge.

**Rule**:
Something the writer must always or never do, from the operator ("never name a customer"), on the account's Rules and facts page. The writer never breaks one; a heard thread a rule covers is skipped with the rule as its reason.
_Avoid_: constraint, guideline, policy, directive.

**Next step**:
One of at most three recommendations on Today, derived by rules from the accounts' state, each with where it is done, in this order: comments waiting, then a draft about to go stale. The morning digest says the first its own counts do not.
_Avoid_: tip, suggestion, insight, action item.

## Operations

**Today**:
The operator's first page: what waits on them across every account (reply drafts, unread threads, switchers, comments), the next steps, the notifications and the open checklist items.
_Avoid_: dashboard, home, inbox, feed.

**Checklist item**:
Something only the operator can do, opened when Stepradar is blocked: set a key, or connect an account again. The bio and the voice are no items: the bio is a hint on the account's profile, and the voice is learned on its voice page. Items are listed by how much they hold back, a missing key first, then a connection, then the oldest. An item that asks for a step Stepradar sees (setting the key, connecting) closes once the step is taken.
_Avoid_: todo, task, ticket.

**Job**:
One unit of work a cron, an agent or the operator queued: a kind, the account it works for, the role that owns it, and a status (`queued`, `running`, `done`, `failed`). Every job runs on the backend. Jobs are the audit trail of what an account's agents did.
_Avoid_: task, action, run, step.

**Request**:
Work only something outside the backend can do, stored for it to claim once and answer (ADR 0009): today, the extension reading a subreddit's new posts in the operator's Chrome. A request waits, is claimed, then is answered with what was read, checked before anything reads it, or failed with why; a claim never answered is handed out again. An answered request is heard by a listen job, so a Reddit sweep shows where every sweep does.
_Avoid_: task, ticket, message, errand.

**Provider**:
An external capability behind an interface with a mock and a real adapter: `llm`, the `classifier` (a fast model that reads every heard thread for whether a customer is in it and an answer is worth it), a **platform reader** per platform, the `web search` (Google through Serper), the `site` (the product's website, read once for a profile proposal) and the `notifier` (web push). The mode is chosen explicitly per deployment; the operator's keys (the Anthropic key, the Serper key, the Reddit app's) are stored from the setup and the Providers page, write-only; nothing falls back to mock when a key is missing.
_Avoid_: integration, service, plugin, connector.

**Platform reader**:
The provider for one platform, read only: search (for the listener), the mentions of the account, the account's own activity (for the match and the history import), the comments under an item, a community's rules, the discussion a reply joins, a thread read whole by its id (for the web search), and where a pasted thread was said. A platform reader says which of these it can do; what it cannot do is a manual step the operator sees.
_Avoid_: scraper, client, API (fine as the mechanism).

**Pause**:
The operator's kill switch on an account: nothing listens, drafts or notifies for it until it is resumed. Nothing is lost.
_Avoid_: disable, stop, archive, mute (that is quiet hours).
