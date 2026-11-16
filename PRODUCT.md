# Stepradar

<!-- impeccable:product-schema 1 -->

**Register**: product

## Platform

web

The studio is a web app, installable from the browser (web manifest and a service worker). Notifications are web push; on an iPhone a push arrives only once the studio is on the Home Screen.

## Users

One operator per install: a founder or marketer with a product to grow, short on time, checking in several times a day from a laptop or a phone. They connect their own accounts, read a short list of threads worth answering with a draft for each, post the ones they like in their own words, and get a push notification when someone answers them. They never want to scroll four feeds to find the one thread that matters.

## Product Purpose

Stepradar is the operator's engagement desk on Reddit, Hacker News, X, LinkedIn and product forums such as the n8n Community. It finds the conversations where the operator's future customers talk about the problem the operator's product solves, drafts replies and posts in the operator's own voice, and waits. The operator posts by hand from their own accounts. Stepradar then finds what went out, measures it, tells the operator the moment someone answers, and says what to do next.

The business goal: attention, followers and users for the operator's product by being genuinely useful where its customers already talk, without ads and without fake accounts. Anyone can run it for their own product today; accounts, billing and several workspaces come later.

## Positioning

Stepradar never posts. It hands the operator a few judged replies a day, each with what it adds, and the disclosure rule lives in the code.

## Operating Context

- The operator opens the studio between other work, on a laptop or a phone, and acts on Today first.
- Every word that reaches a platform is posted by the operator from their own account. On Reddit, Hacker News and the forums they rewrite a draft in their own words before posting it; the match then finds the posted item by where and when it went out (ADR 0004).
- The operator's own keys run the agents (an Anthropic key, platform keys), stored from the setup and the Providers page (ADR 0005). A reply costs several writer and judge calls on that key, so a daily budget caps the replies.
- Providers run in mock or real mode, and the studio says which. A capability a platform does not offer is a manual step the operator sees.

## Capabilities and Constraints

- The unit is an account: one of the operator's own accounts on one platform. The sponsor (the operator's product) is stored on the workspace, never written into copy or prompts.
- Replies come first and each is judged before the operator reads it; a weak one is passed on with the reason. Posts are made only when the operator asks. Suggestions come from an agents' discussion the operator asks for, and nothing is created until the operator accepts one (ADR 0006).
- No experiments: nothing is tested in turn (ADR 0006).
- Reddit and Hacker News have read APIs. X runs by hand until its reader comes; LinkedIn runs by hand. No browser extension in v1 (ADR 0004).
- Undecided: user accounts, billing and several workspaces per install.

## Brand Commitments

Calm, plain, honest. The app reports what the operator posted and what it earned, in numbers the operator can read in ten seconds. It never hypes a result and never hides a failure: a failed job or a removed comment is shown in red with the reason.

Copy uses the glossary in CONTEXT.md: account, draft, post, reply, match, comment, signal, community, suggestion, checklist item, tracked link, report. The demo seed's sponsor is Formstep.

## Evidence on Hand

None to show yet. There are no testimonials, customers, results or benchmarks. The demo seed (Formstep, its accounts and a planned week) is the only data a screen or a page may show. Never fabricate any.

## Product Principles

1. **The operator posts, Stepradar never does.** Every word that reaches a platform goes out by the operator's hand from their own account. Stepradar listens, drafts, matches, measures and notifies.
2. **Today is the home.** One page answers what needs the operator now: comments waiting, drafts ready, posts due, next steps.
3. **Affiliation is said out loud.** A draft that names the product says the operator builds it. A draft never speaks as a customer, and a community whose rules forbid self-promotion never hears the product's name.
4. **Where customers ask, nowhere else.** A found thread is kept only when someone there may need the product: asking for a tool, weighing one, stuck with a competitor (ADR 0007). Reach decides nothing. Most drafts still help without naming the product; the sponsor dial caps the ones that name it unasked.
5. **A reply worth posting, or none.** The writer reads the whole thread and what was already answered; a judge reads every reply before the operator does, and a weak one is passed on with the reason. Posts are made only when the operator asks, and suggestions come from a discussion the operator asks the agents for (ADR 0006).
6. **Nothing silent.** Missing keys, expired connections and platforms without an API surface as checklist items or manual steps, never as mock data pretending to be real.

## Anti-references

- Social media management dashboards with twelve widgets and a funnel chart in every color: the report is one funnel and one line chart.
- Growth hacks that hide who is speaking: sock puppets, fake reviews, karma farms, planted questions. Stepradar drafts for one real person who says who they are.
- Reply bots that spray the same pitch into every thread: the listener keeps a few threads a day per account, and the writer reads the thread, the community's rules and the operator's directives.

## Surfaces

- **Setup** (first run): what Stepradar does, the product (name, website, one-sentence pitch), then the operator's accounts.
- **Today** (home): comments waiting with their drafted answers, reply drafts, people stuck with a competitor (switchers) to write to by hand, posts due, next steps, and the week ahead.
- **Account**: chat with directives, communities with their rules, voice, strategy, memory, report.
- **Drafts and posted items**: open the thread, copy, mark as posted, skip; what went out with its numbers and comments.
- **Report**: per account and across accounts, the reach line and the funnel.
- **Signals**: what the researcher found, by source; a reply or a post from any of them, and on request the agents' discussion with its suggestions.
- **Checklist**: everything waiting on the operator: connections, keys, manual steps.
- **Providers**: which platform readers run in mock or real mode, what each can do, and the devices that get notifications.
