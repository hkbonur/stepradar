# Stepradar

<!-- impeccable:product-schema 1 -->

**Register**: product

## Platform

web

The studio is a web app, installable from the browser (web manifest and a service worker). Notifications are web push; on an iPhone a push arrives only once the studio is on the Home Screen.

## Users

One operator per install: a founder or marketer with a product to grow, short on time, checking in several times a day from a laptop or a phone. They connect their own accounts, read a short list of threads where someone may need their product, with a judged draft for each, post the ones they like in their own words, write to the people stuck with a competitor, and get a push notification when a likely customer asks or someone answers them. They never want to scroll four feeds to find the one thread that matters.

## Product Purpose

Stepradar finds the people who may become customers of the operator's product, and drafts what to say to them: signals and drafts, nothing else (ADR 0008). On Reddit, Hacker News and product forums such as the n8n Community it finds the threads where someone has the problem the product solves, and the people stuck with one of its competitors; it drafts a reply in the operator's own voice that a judge has read, and waits. The operator posts from their own accounts: by hand, or on Reddit with Submit, which has Stepradar's extension post the reply as they approved it. Stepradar then finds what went out, drafts an answer to each comment under it, and tells the operator what waits.

The business goal: users for the operator's product by being genuinely useful where its customers already ask, without ads and without fake accounts. Anyone can run it for their own product today; accounts, billing and several workspaces come later.

## Positioning

Stepradar posts nothing on its own. It hands the operator a few judged replies a day to people who may need the product, each with what it adds, and the disclosure rule lives in the code.

## Operating Context

- The operator opens the studio between other work, on a laptop or a phone, and acts on Today first.
- Every word that reaches a platform is posted by the operator from their own account. On Reddit, Hacker News and the forums they rewrite a draft in their own words before posting it; the match then finds the posted item by where and when it went out (ADR 0004).
- The operator's own keys run the agents (an Anthropic key, platform keys), stored from the setup and the Providers page (ADR 0005). A reply costs several writer and judge calls on that key, so a daily budget caps the replies.
- Providers run in mock or real mode, and the studio says which. A capability a platform does not offer is a manual step the operator sees.

## Capabilities and Constraints

- The unit is an account: one of the operator's own accounts on one platform. The sponsor (the operator's product) is stored on the workspace, never written into copy or prompts.
- Stepradar keeps signals and drafts only: a found thread with a customer in it, answered by a judged reply, and a switcher (ADR 0008). It plans and writes no posts, keeps no reach, clicks or strategy, and has no chat.
- Each reply is judged before the operator reads it; a weak one is passed on with the reason. A posted reply is final: what counts after it went out is whether someone answered it.
- Hacker News and Discourse forums have read APIs. Reddit's needs an approved app, which new apps rarely get, so a daily web search (Google through Serper, on the operator's key) finds Reddit threads and threads that rank for what a customer types; a Reddit thread found that way waits for the operator to paste it before anything is drafted (ADR 0008). X runs by hand until its reader comes; LinkedIn runs by hand. No browser extension in v1 (ADR 0004).
- Undecided: user accounts, billing and several workspaces per install.

## Brand Commitments

Calm, plain, honest. The app says what waits on the operator and what went out, in words the operator can read in ten seconds. It never hypes a result and never hides a failure: a failed job is shown in red with the reason.

Copy uses the glossary in CONTEXT.md: account, signal, draft, reply, switcher, match, comment, community, rule, fact, checklist item. The demo seed's sponsor is Formstep.

## Evidence on Hand

None to show yet. There are no testimonials, customers, results or benchmarks. The demo seed (Formstep, its accounts, their drafted replies and a switcher) is the only data a screen or a page may show. Never fabricate any.

## Product Principles

1. **The operator approves every word.** Every word that reaches a platform is the operator's, from their own account: posted by their hand, or on Reddit by Submit, one click per reply, which has the extension post exactly what they approved. Stepradar never likes, votes, follows or joins.
2. **Today is the home.** One page answers what needs the operator now: comments waiting, drafts ready, switchers to write to, next steps.
3. **Affiliation is said out loud.** A draft that names the product says the operator builds it. A draft never speaks as a customer, and a community whose rules forbid self-promotion never hears the product's name.
4. **Where customers ask, nowhere else.** A found thread is kept only when someone there may need the product: asking for a tool, weighing one, stuck with a competitor (ADR 0007). Reach decides nothing. Most drafts still help without naming the product; the sponsor dial caps the ones that name it unasked.
5. **A reply worth posting, or none.** The writer reads the whole thread and what was already answered; a judge reads every reply before the operator does, and a weak one is passed on with the reason.
6. **Signals and drafts, nothing else.** What does not find a customer or write a better reply is not built: no posts, no reach, no strategy, no chat (ADR 0008).
7. **Nothing silent.** Missing keys, expired connections and platforms without an API surface as checklist items or manual steps, never as mock data pretending to be real.

## Anti-references

- Social media management dashboards with twelve widgets and a funnel chart in every color: Stepradar keeps no numbers of reach at all.
- Growth hacks that hide who is speaking: sock puppets, fake reviews, karma farms, planted questions. Stepradar drafts for one real person who says who they are.
- Reply bots that spray the same pitch into every thread: the listener keeps a few threads a day per account, and the writer reads the thread, the community's rules and the operator's rules and facts.

## Surfaces

- **Setup** (first run): what Stepradar does, the product (name, website, one-sentence pitch), where customers ask (the community finder), then the operator's accounts there.
- **Today** (home): comments waiting with their drafted answers, reply drafts, threads found on the web to paste, people stuck with a competitor (switchers) to write to by hand, and next steps.
- **Account**: its settings and reply budget, what the listener read and kept, communities with their rules, where customers ask (the community finder), connection, voice, its rules and facts, and its recent jobs with what each did.
- **Replies and posted items**: open the thread, copy, mark as posted, skip with why, paste a thread, the threads the listener dropped with why and Draft a reply on any of them; what went out with the comments under it.
- **Checklist**: everything waiting on the operator: connections, keys, manual steps.
- **Providers**: which platform readers run in mock or real mode, what each can do, and the devices that get notifications.
