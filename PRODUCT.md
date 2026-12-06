# Stepradar

<!-- impeccable:product-schema 1 -->

**Register**: product

## Platform

web

The studio is a web app on localhost, beside a local backend, Stepradar's Chrome extension and a Claude Code plugin, all on the operator's own computer (ADR 0009, 0010). It sends no notifications: the inbox and the plugin say what waits, and once a day the listening Claude Code session tells the operator what waits and what goes stale today.

## Users

One operator per install: a founder or marketer with a product to grow, short on time, who works in Claude Code and checks in several times a day. They add their own accounts, read a short list of threads where someone may need their product, with a judged draft for each, post the ones they like, and write to the people stuck with a competitor, to the sites whose pages their customers read, and to the organizations that may need their product. They never want to scroll four feeds to find the one thread that matters.

## Product Purpose

Stepradar finds the people who may become customers of the operator's product, and drafts what to say to them: signals and drafts, nothing else (ADR 0008). On Reddit, X, LinkedIn and product forums such as the n8n Community it finds the threads where someone has the problem the product solves, and the people stuck with one of its competitors; it drafts a reply in the account's tone that a judge has read, and waits. The operator posts from their own accounts: by hand, or on Reddit with Submit, which has Stepradar's extension post the reply as they approved it. Stepradar then finds what went out, drafts an answer to each comment under it, and lists what waits in the inbox.

It also finds **backlinks** (ADR 0014): pages on other sites whose readers may need the product, such as lists of tools, guides that name tools, perk sites and directories, round-ups of its competitors first. It finds them in Google's results, signed out, and drafts the message to each site when the operator asks. The operator sends it from their own mailbox. Then Stepradar reads the page to see whether the product went live there, and later whether it was lost.

And it finds **prospects** (ADR 0020): organizations that may need the product, found on their own sites. Claude researches segments from the product, several readers at once and a judge that ranks them, and the operator keeps the ones they want (ADR 0021), each a kind of organization with its language and country; for each, Google's results are read signed out, the organizations' own pages read as any visitor reads them, a judge keeps the best with the words on the page that show the need and how to approach each, and who to write to is taken only from what the site publishes: its people by name, its own address, or its contact form. When the operator asks, the writer drafts one email to each, in the segment's language, after their writing guide, and a judge reads it first. The operator sends it from their own mailbox.

The business goal: users for the operator's product by being genuinely useful where its customers already ask, without ads and without fake accounts. Anyone can run it for their own product today; accounts, billing and several workspaces come later.

## Positioning

Stepradar posts nothing on its own. It hands the operator a few judged replies a day to people who may need the product, each with what it adds, and the disclosure rule lives in the code.

## Operating Context

- The operator opens the studio between other work, and works down the inbox.
- Every word that reaches a platform is posted by the operator from their own account, and every message to a backlink's site is sent from their own mailbox. On Reddit they approve it with Submit; on a forum they post it by hand, and the match finds the posted item by where and when it went out (ADR 0004).
- The operator's own Claude Code session does the thinking, on their subscription, while it listens (ADR 0010). Stepradar holds no keys. A reply costs several writer and judge asks, so a daily budget caps the replies.
- A capability a platform does not offer is a manual step the operator sees.

## Capabilities and Constraints

- The unit is an account: one of the operator's own accounts on one platform. The sponsor (the operator's product) is stored on the workspace, never written into copy or prompts.
- Stepradar keeps signals and drafts only: a found thread with a customer in it, answered by a judged reply, and a switcher (ADR 0008). It plans and writes no posts, keeps no reach, clicks or strategy, and has two chats, each bound to one thing: the one on a draft (ADR 0012) and the one on the segments (ADR 0022).
- Each reply is judged before the operator reads it; a weak one is passed on with the reason. Each draft to a found thread comes with a brief: what the post asks, what the comments say, what the rules allow, Claude's call and a few alternatives; the operator can talk with Claude about the draft before posting (ADR 0012). A posted reply is final: what counts after it went out is whether someone answered it.
- Four platforms: Reddit, read and posted through Stepradar's extension in the operator's signed-in Chrome; X and LinkedIn, searched through the same extension and posted by hand (ADR 0013); and forums on Discourse or inSided, read the way any visitor reads them (ADR 0010).
- Backlinks: Google's first results page for each backlink search, read signed out in an incognito window by the extension, each page then read as any visitor reads it, and kept on Claude's fit (ADR 0014). They are ordered by Google's position and the domain's Tranco rank as measured, never by a rating Stepradar makes up. One site gets a message once a year, at most one follow-up a week later, and once a lost link is found, one message asking for it back. At most fifteen messages written cold go out a week, each written as the operator after their writing guide, from the page as read just before, with a way to say no (ADR 0016). Stepradar sends nothing and fills in no form.
- Prospects: Google's first results page for each segment's prospect search, in its language and country, read signed out like backlinks, each organization's own pages then read for its fit and who to write to (ADR 0020). An address is never guessed and never bought from a finder. One organization gets one email a year, at most fifteen a week, with its own budget beside the backlinks'. A domain written to, or that said no, as a backlink or a prospect is closed for the other.
- Competitor communities: a competitor's own help forum (Jotform's answers, the Typeform Community), read every four hours as any visitor reads it, only for switchers, whom the operator writes to by hand; nothing is ever answered there (ADR 0011).
- Undecided: user accounts, billing and several workspaces per install.

## Brand Commitments

Calm, plain, honest. The app says what waits on the operator and what went out, in words the operator can read in ten seconds. It never hypes a result and never hides a failure: a failed job is shown in red with the reason.

The studio looks like the category standard on purpose, made to Linear's level of craft: white, one accent, no decoration. Less is shown at once: a row is two lines, measures and reasons sit one fold away, and each screen has one primary action.

Copy uses the glossary in CONTEXT.md: account, signal, draft, reply, switcher, match, comment, community, rule, fact, blocker, inbox, backlink, prospect, segment. The demo seed's sponsor is Formstep.

## Evidence on Hand

None to show yet. There are no testimonials, customers, results or benchmarks. The demo seed (Formstep, its accounts, their drafted replies and a switcher) is the only data a screen or a page may show. Never fabricate any.

## Product Principles

1. **The operator approves every word.** Every word that reaches a platform is the operator's, from their own account: posted by their hand, or on Reddit by Submit, one click per reply, which has the extension post exactly what they approved. Stepradar never likes, votes, follows or joins.
2. **The inbox is the home.** One list answers what needs the operator now: blockers, drafts ready, comments waiting, switchers to write to, and the backlinks and prospects that wait on them.
3. **Affiliation is said out loud.** A draft that names the product says the operator builds it. A draft never speaks as a customer, and a community whose rules forbid self-promotion never hears the product's name.
4. **Where customers ask, nowhere else.** A found thread is kept only when someone there may need the product: asking for a tool, weighing one, stuck with a competitor (ADR 0007). Reach decides nothing about a thread. A backlink is kept on Claude's fit, then ordered by what Google and Tranco measured, shown as measured (ADR 0014); a prospect is kept on its own site's words, never on a bought list (ADR 0020). Most drafts still help without naming the product; the sponsor dial caps the ones that name it unasked.
5. **A reply worth posting, or none.** The writer reads the whole thread and what was already answered; a judge reads every reply before the operator does, and a weak one is passed on with the reason.
6. **Signals, backlinks, prospects and drafts, nothing else.** What does not find a customer, a page its customers read, an organization that may need the product, or write a better reply or message is not built: no posts, no reach, no strategy, and no chat but two that are each bound to one thing: the one on a draft, which only improves or questions that draft, and the segment chat, which only settles which kinds of organization to write to (ADR 0008, ADR 0012, ADR 0014, ADR 0020, ADR 0022). What the operator marks on a prospect they wrote to is counted per segment, and the inbox points at the segment that answers.
7. **Nothing silent.** A session not listening, an extension not seen and a failed job surface as blockers, never as mock data pretending to be real; every save says it saved.

## Anti-references

- Social media management dashboards with twelve widgets and a funnel chart in every color: Stepradar keeps no numbers of reach for what it posts. The Backlinks page's outreach numbers are one plain line, counted from the backlinks.
- Growth hacks that hide who is speaking: sock puppets, fake reviews, karma farms, planted questions. Stepradar drafts for one real person who says who they are.
- Link-building outreach at volume: sequences, paid links, link exchanges and guessed addresses. One site gets one message a year from the operator's own mailbox, written for that page, with a way to say no. The same holds for a prospect: no contact lists, no guessed addresses, no sequences.
- Reply bots that spray the same pitch into every thread: the listener keeps a few threads a day per account, and the writer reads the thread, the community's rules and the operator's rules and facts.

## Surfaces

- **Setup** (first run), one step at a time, each checked: Claude Code (the plugin and a listening session), the product (name, website, pitch, competitors and search terms Claude proposes), the Chrome extension, the first account, where it listens, a first listen.
- **Inbox** (home): blockers, reply drafts, comments with their drafted answers, switchers, backlinks and prospects, in one list beside the open item, with the pointers: up to three lines on where the operator's own results point (ADR 0022). Each blocker is a strip under the page's bar. How Stepradar stands (the session, the extension, the agents) is one line at the foot of the sidebar, which opens Settings or Activity. **Activity** has its own page: what the agents run now, what runs next, and what they read and kept today. An open reply shows Claude's call over the draft; its why, the rest of the brief and the draft chat fold under it.
- **Account**: one page: where it listens with each community's rules and what each found, what it posted in the last 14 days, then folded how it writes (its profile, rules and facts), the threads read and not kept and the ones the writer passed on, each with a way to draft it anyway; pause and delete.
- **Backlinks**: a tab per status, each backlink as a row beside the open one with who reads its page, its message and where it stands, what was measured folded; how the last pass went and what came of the outreach; the backlink searches and the affiliate program on a tab of their own.
- **Prospects**: a tab per status, each prospect as a row beside the open one with why it may need the product, who to write to and where that was found, and its email; the segments, which Claude can propose from a research or talk through with the operator in the segment chat, with their prospect searches, last pass and results (written to, wrote back, signed up), on a tab of their own.
- **Settings**: the product, the session, the extension and its token.
- **Help** (`/help`): what Stepradar does and does not, a day in five steps, how to work a draft, what Activity, the sidebar's status line and each blocker mean, and the words it uses. The empty inbox says what Stepradar did and links here; the first draft opened shows its three steps once.
