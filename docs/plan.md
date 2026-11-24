# Stepradar: plan

Written 2026-10-22. This plan replaces the video plan (slices 1 to 17, in git up to commit 7978fcd). The decision is ADR 0004.

## The decision

Stepradar stops making videos. It becomes the operator's engagement desk on Reddit, Hacker News, X and LinkedIn. It finds the conversations where the sponsor's future customers talk about the problem the sponsor solves. It drafts replies and posts in the operator's voice. The operator posts them by hand from their own accounts. Stepradar then finds what went out, measures it, tells the operator when someone answers, runs experiments, and says what to do next.

**Stepradar never posts, likes, votes or follows.** Every word that reaches a platform is posted by a person from their own account. This one rule removes the runner, the publisher, every write scope on every platform API, and the automation risk to the operator's accounts.

## The loop

There are two loops. They share the drafts, the match, the comments, the metrics and the experiments.

**Reply loop.** The listener sweeps each account's communities for threads worth answering. The writer drafts a reply for each one it keeps, within the day's reply budget. The operator opens the thread, pastes or rewrites the draft, and posts it. The match finds the posted comment in the account's own activity. The analyst measures it for a week. Comments under it come back as notifications, each with a drafted answer.

**Post loop.** The researcher turns the week's signals into ideas. The planner spreads them over the week by the account's cadence. The writer drafts each post the day before it is due. The operator posts it. From there it runs like a reply: match, measure, comments, notifications.

Both loops feed one strategy per account. The strategy review moves weight toward the communities and pillars that earn the most. Experiments test one dimension at a time. The Today page shows the next steps.

## Ground rules

These rules live in `core/disclosure.ts` and in the writer's prompt. A draft that breaks one is refused when stored, rewritten once, and then skipped with the reason.

1. **Affiliation is stated.** A draft that names the sponsor says that the operator builds it, in the account's own affiliation line ("I'm building Formstep, so take this with salt"). The operator sets the line once per account.
2. **No borrowed experience.** No draft speaks as a customer, a reviewer or a third party who found the sponsor.
3. **Community rules win.** The listener reads each community's rules (a subreddit's rules, HN's guidelines). A draft never names the sponsor in a community whose rules forbid self-promotion.
4. **The sponsor dial caps mentions.** It caps the share of an account's posted drafts that name the sponsor, over a rolling seven days. The default is 1 in 10. Most drafts help without any mention, and that is how an account earns karma and followers.
5. **Pain-point posts ask a real question.** A post that asks people how they handle a problem asks it openly. The sponsor appears only if it comes up in the operator's own later reply, and then with the affiliation line.
6. **Each platform gets the draft shape it tolerates.**

| Platform | Draft shape | Why |
| --- | --- | --- |
| X | Ready-to-post text, one part per post in a thread | Short format; voice learned from the account's history. |
| LinkedIn | Ready-to-post text | Long format; voice learned from history. |
| Reddit | Full text, marked "rewrite in your words" | Many subreddits remove text that reads machine-written. |
| Hacker News | Talking points (at most three) and the facts or links to cite | HN moderators remove generated comments. The operator writes the comment. |

On X and LinkedIn the match measures how much the operator changed each draft. The writer reads that number, so drafts move toward what the operator actually posts. On Reddit and HN the operator is expected to rewrite, so the number means nothing there and the writer never learns from it.

## Do we need a Chrome extension?

Not for v1.

- **Reading:** Reddit, Hacker News and X have read APIs. These APIs cover finding threads, the operator's own activity, comments and counts. Convex actions call them directly. X still runs by hand in v1, like LinkedIn, until its API tier is chosen (decision 3).
- **Posting:** stays manual by design. An extension that clicks Post would bring back the automation this plan removes.
- **Knowing what was posted:** the match reads the account's own recent activity through the same APIs. No paste and no extension are needed, except on LinkedIn.
- **LinkedIn is the gap.** LinkedIn has no read API for search or for a member's own posts and comments without partner approval (check this when the keys are set up). In v1, LinkedIn runs by hand: drafts are written, the operator pastes the post's link, and counts are typed in or skipped. LinkedIn's own notifications cover its comments.

An extension earns its place later if one of these becomes worth the build:

- LinkedIn coverage beyond pasting links. The extension would read only the pages the operator opens, never crawl.
- Opening a thread with its draft in a side panel, with a button that puts the text into the compose box. The operator still clicks Post.
- Capturing the posted link at the moment of posting, with no wait for the match.

If it comes, the extension talks to Convex over HTTP with a token, the way the runner does today. It gets its own ADR.

Headless browsing as the operator (the runner's Playwright profile) is off the table. LinkedIn and X forbid it, and it puts the operator's real accounts at risk.

## Architecture

```
 Operator ── posts by hand ──► Reddit · Hacker News · X · LinkedIn
    │                                   ▲ read only
    │ browser                           │
    ▼                                   │
 Studio SPA (Cloudflare Worker)         │ platform readers (mock | real)
  Today · Drafts · Posted · Accounts    │
  Experiments · Reports · Providers     │
    │ Convex client                     │
    ▼                                   │
 Convex backend ────────────────────────┘
  core/       listener, drafts, disclosure, match, comments,
              suggestions, strategy, next steps, attribution
  private/    operator queries and mutations
  internal/   researcher, writer and analyst actions, schedule fan-out
  crons.ts    listen, match, comments, metrics, sweep, review
  providers/  llm · platforms/{reddit,hackernews,x,linkedin,discourse}
              notifier (web push)
    │                          │
    ▼                          ▼
 Web push ──► phone, laptop
```

What changes per package:

- **`apps/runner`: deleted.** Nothing needs the operator's machine. Every job runs on the backend, so the job runtime field, the `runners` table, the `/runner/*` routes and `RUNNER_TOKEN` go too.
- **`apps/studio`:** new home (Today), drafts with copy, open and skip, posted items with comments, and account pages. The worker keeps serving the SPA and `/go/:slug`. It drops `/p/:handle`.
- **`packages/convex`:** same layers. The domain moves from episodes to posts, replies and comments. One provider per platform replaces the signals, engagement, timeline and comments providers.
- **`packages/shared`:** video types go (beats, shots, renders, formats, appearance, media, assets, publications, runner payloads). Status machines are added for posts, replies and comments.

### Platform readers

One provider interface per platform replaces four. A platform reader can:

- **search:** find threads and comments for the listener, and items for the researcher;
- **activity:** list the account's own recent posts and comments, for the match and the history import;
- **comments:** list answers under one item since a time, plus mentions;
- **counts:** read one item's numbers;
- **account:** read the account's karma or followers.

Each reader states which of these it supports. A missing capability makes that step manual and visible: a checklist item on the account, never mock data (ADR 0002). On a platform without search (X and LinkedIn in v1), the operator pastes a thread's link and the text they want to answer, and the writer drafts a reply to it like any heard post.

| | Hacker News | Reddit | X | LinkedIn | Forum on Discourse (slice 16) |
| --- | --- | --- | --- | --- | --- |
| search | Algolia, stories and comments | Data API, per subreddit and keyword | API v2 recent search | none: the operator pastes a thread | `search.json`, topics by their first post |
| activity | Firebase `user.submitted` | `/user/<name>/comments` and `/submitted` | user timeline | none: paste the link | `user_actions.json`, topics and replies |
| comments | Firebase item `kids` | inbox: comment replies and mentions | mentions and conversation search | none: LinkedIn's own notifications | posts after the last read in a topic; a reply's replies; no mentions |
| counts | story points and comment count; comment scores are not public | score (fuzzed) and comment count | impressions, likes, replies, reposts, profile visits | typed in, or none | reads, likes and replies |
| account | karma | link and comment karma | followers | followers, typed in | likes received |
| access | free, no key; the account is its username | OAuth web app; one refresh token per connected account; check the free-tier limits and the commercial terms at setup | paid; by hand in v1, real reader once a tier is chosen | by hand; check partner access later | free, no key, public forums only; a forum on other software (the Zapier Community) is run by hand like LinkedIn |

The mock reader of each platform is deterministic from its inputs, as today.

### Notifier: web push

The notifier is a new provider. Its real adapter is web push from the studio (decision 1), and its mock adapter only records the notification.

- **What it sends.** A comment notification within ten minutes of the comment. Several comments in that window go out as one ("3 new comments"). It also sends a morning digest: drafts ready, posts due, next steps. Quiet hours are a workspace setting.
- **The payload.** A title ("u/someone answered you on r/n8n"), the first 120 characters, the URL to open (the comment on the Posted page, or Today), and a tag. The tag is the comment's id, so a repeat replaces the earlier notification instead of stacking.
- **The studio becomes installable.** It gets a manifest and icons, plus `public/sw.js`, a service worker. The worker shows each push, and a click focuses the studio or opens it at the payload's URL.
- **Subscribing.** A "Turn on notifications" button on Today and on Providers. A browser only asks for permission after a click. The button subscribes with the VAPID public key and stores the subscription, one per device. Providers lists the devices, each with Remove.
- **Sending.** A Node action (`"use node"`) uses the `web-push` package with `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`. A 404 or 410 from the push service deletes that subscription. Any other error is written on the notification and shows on Providers. A missing key is an error that names the key (ADR 0002).
- **Mock mode.** Nothing is pushed. The notification row is marked mock, and Today's in-app list shows it the same way.
- **iPhone.** Push reaches an iPhone only after the studio is added to the Home Screen (iOS 16.4 or later). The button says so on iOS.
- **Local development.** Service workers need a secure context, and `localhost` counts as one.

## Domain model

### Glossary changes (CONTEXT.md)

| Term | Change |
| --- | --- |
| **Account** | New. Replaces **Persona**. One of the operator's own accounts on one platform: handle, platform, niche, audience, pillars, communities, affiliation line, sponsor dial, reply budget, cadence, voice, strategy. It owns its signals, drafts, experiments, memory, chat and report. The operator connects as many as they like, several on one platform if they have them (decision 2). It shows as the platform's logo and its handle. _Avoid_: persona, profile, bot. |
| **Post** | Redefined. Replaces **Episode** and **Publication**. An original post on one account, from idea to measured. Its text is the post's draft until the match finds what went out. |
| **Reply** | Generalized from X to every platform. A draft answer to someone else's thread or to a comment, posted by the operator. |
| **Draft** | Redefined. Text the writer wrote for the operator to post: a post's or a reply's. |
| **Match** | New. Finding the operator's real post or comment that came from a draft, or the link the operator pasted. _Avoid_: verify, detect, sync. |
| **Comment** | Redefined. Someone's answer under one of the operator's matched posts or replies, or a mention of the account. It becomes a notification and gets a drafted answer. |
| **Community** | New. Where an account takes part: a subreddit, Hacker News (with Ask and Show), an X topic, a LinkedIn audience. It has rules, a self-promotion flag and a weight in the strategy. |
| **Affiliation line** | New. How an account says it builds the sponsor. |
| **Next step** | New. One of at most three recommendations on Today, each with its reason and numbers. |
| **Agent** | Three roles: researcher (signals, listening, comments, morning brief), writer (drafts), analyst (match, metrics, experiments, strategy, next steps). The producer and the publisher go. |
| Removed | Look, Voice (spoken), Beat, Shot, Recipe, Render, Script, Publish package, Sponsor segment (a draft names the sponsor or it doesn't), Description format, Runner, Link in bio, Asset, Asset library, Generated picture. |

### Status machines (shared)

- **Post:** idea → draft → posted → measured. A post can also end skipped, killed or failed.
- **Reply:** heard → draft → posted → measured. A reply can also end skipped (with the reason: writer passed, rule, community forbids it, operator skipped, draft went stale) or failed.
- **Comment:** new → seen → answered or dismissed. A comment becomes answered by itself when the match finds the operator's reply under it.

When the operator copies a draft or opens its thread, Stepradar stamps `openedAt` on it. The stamp only orders candidates. The match also considers drafts that were never opened, since the operator may find the thread on the platform itself. A draft still unmatched 48 hours after it was written or opened goes back to waiting with a line that asks for the link.

### Match rules (core/match.ts)

The match compares the account's own new items with every draft waiting on that account. The drafts on Reddit and HN are meant to be rewritten, so the match rests on where and when the operator posted. Text similarity only breaks ties.

- **A reply** matches a draft when the operator's comment has the same parent (thread or comment id) and was posted after the draft was written. When several of the operator's comments share that parent, the one with the closest text wins. Similarity is measured on normalized word shingles.
- **A post** matches a draft when it is in the same community, was posted on the draft's day or the day after, after the draft was written, and its title (or, on X and LinkedIn, its first line) is at least a quarter alike to the draft's (`POST_SIMILARITY_MIN`). When several posts qualify, the closest wins.
- An own item that matches no draft is still stored, as posted without a draft. The operator's own posts count in the report too.
- The match stores the posted time, the external id and the URL, and a reply's posted text. On X and LinkedIn it also stores the edit share, and a single post there takes the posted words; a Reddit or Hacker News post keeps its parts, since the item is a title and a body.
- A pasted link is fetched and matched the same way. On LinkedIn the pasted link is trusted as given.

### Tables

| Table | Change |
| --- | --- |
| `workspaces` | Drop `signInRequiredHosts` and `signedInHosts`. Add notifier settings and quiet hours. |
| `personas` → `accounts` | Add `platform`, `externalUserId`, `affiliationLine` and cadence (posts a week, reply budget). Drop `color`, `formats`, `voiceId`, `voiceDescription`, `appearance`, `sponsorRampEpisodes`, `episodesPerWeek`, `autoApprove`, `autoPublish` and `bible` (folded into the voice and the rules). |
| `connections` | New. One row per account that needs OAuth (Reddit in v1): the refresh token, scopes, when it connected, and the last error. It is kept apart from `accounts` so no query that lists accounts ever sends a token to the studio. |
| `pushSubscriptions` | New. One row per device: endpoint, `p256dh` and `auth` keys, a device label, `createdAt`, `lastOkAt`. |
| `episodes` + `publications` → `posts` | One row per post on one account. Keep the concept, hook, pillar, signals, experiment, variant and plan day. Add community, title, parts, `openedAt`, `postedText`, `editShare`, `externalId`, `url` and `postedAt`. Drop the shot plan, shots, renders, format, description, footer and discount stamping. |
| `replies` | Generalize from X: thread URL, community, parent id, draft shape, `openedAt`, `postedText`, `editShare`. Origin adds `comment` (answering a comment on the operator's own item). Drop `queued`, `sending` and `dispatchedAt`. |
| `comments` | New. Account, platform, the post or reply it answers (or none for a mention), external id, author, text, URL, time, status, `notifiedAt`, answer reply id. |
| `communities` | New. Account, name, rules text, self-promotion allowed, weight, `rulesReadAt`. |
| `notifications` | New. Kind (comment, digest, thread took off), the rows it names, channel, `sentAt` and error. It is the log the notifier dedupes on. |
| `accountPosts`, `accountCounts` | Keep, generalized to every platform's history for learning the voice. |
| `metricSnapshots` | Keep. One row per read of a post's or a reply's numbers, as its platform counts them: score and comments on Reddit and Hacker News; impressions, likes, replies, reposts, profile visits and follows on X. The post or reply keeps its latest read. Clicks come from tracked links and signups and paid from conversions, so a snapshot holds neither. |
| `accountSnapshots` | New. One row per read of an account's karma or followers: the report's reach line. |
| `signals` | Keep. Sources: `hackernews`, `reddit`, `x`, `search`, `comments`, `problems`. Drop `google_trends` and `youtube_search`. |
| `experiments`, `journal`, `memories`, `directives`, `messages`, `checklistItems`, `links`, `linkClicks` | Keep (`conversions` went in slice 23). Swap `personaId` for `accountId` and episode ids for post or reply ids. Checklist actions become "connect account" and "set key". A conversion's `via` loses `code`. |
| `jobs` | Keep. Drop `runsOn` and `aliveAt`. |
| `assets`, `generations`, `runners`, `discountCodes` | Drop. There are no discount codes (decision 4). |

No production data exists, so this needs no migration code. Locally: reset, push, then seed a new demo, as CLAUDE.md describes.

## Jobs and crons

| When | Job | Role | Writes |
| --- | --- | --- | --- |
| hourly | `listen` (per account) | researcher | heard replies with their reply test variant |
| after listen | `write_replies` | writer | reply drafts within the reply budget |
| every 10 min | `match` (accounts with waiting drafts) | analyst | posted posts and replies |
| every 10 min | `poll_comments` (items posted in the last 7 days) | researcher | comments, answer drafts, notifications |
| every 6 h | `pull_metrics` | analyst | snapshots, account karma and followers, decisions |
| hourly | `poll_signals` | researcher | signals |
| daily 06:15 UTC | `morning_sweep` | researcher | brief, problem log, morning digest |
| daily 07:30 UTC | write due posts | writer | drafts for tomorrow's posts |
| Monday 06:30 UTC | `review_strategy` | analyst | community and pillar weights, defaults, experiments, journal |
| Monday 07:00 UTC | `plan_week` | writer | next week's post ideas |
| daily 03:00 UTC | age out signals, mark stale drafts | — | — |

These jobs stay: `import_history` (renamed from `import_x_history`, every platform), `learn_voice` and the chat tasks.

These jobs go: `produce`, `publish`, `post_reply`, `open_browser`, `design_voice`, `generate_media`, and the dispatch crons.

Polling cost is the reason for the 10-minute intervals. Hacker News and Reddit are cheap at that rate. X costs money per read, so its intervals follow the tier chosen at setup.

## Experiments, strategy and next steps

**Dimensions.** These stay:

- reply style: tip, question back, own story;
- hook, for posts;
- posting time, for posts (the video plan's publish time);
- post kind: question about a problem, how-to, story, show (Show HN or a demo).

These change:

- reply target: on Reddit and HN, a new thread (under two hours, few comments) against a rising one; on X, peers against big authors;
- sponsor mention: never, against a mention with the affiliation line where the community allows it.

These are new:

- reply length: one or two sentences, against a paragraph or more;
- call to action on posts: ends with a question, against no question.

These go: concept, video length, video CTA, description format.

**Goal metric ladder:** clicks, then the platform's reach (slice 23 took out paid and signups) (CONTEXT.md, "Reach"): impressions on X, points on Reddit and on a Hacker News story. A Hacker News comment has no reach, because HN comment scores are not public, and LinkedIn's numbers are not read. Unsponsored drafts are judged on reach. That is the honest version of growing karma and followers: helpful drafts, measured.

**Strategy review.** It keeps today's rules (pillar weights, publish hours, re-tests). It adds community weights: more drafts where the account earns more reach and clicks per item, fewer where it earns nothing. A community that removed a comment or banned the account drops to zero and becomes a checklist item.

**Next steps.** These are rule-based and derived on read, at most three:

1. comments waiting on the operator;
2. a thread the operator took part in that is taking off;
3. a draft that has waited too long;
4. an experiment one exposure short of a decision;
5. what the latest decision changes.

Each step names its numbers. The LLM only phrases the morning digest.

**Small samples.** A person posts maybe 5 to 20 items a day. Decisions come slowly. The experiments page says how many exposures each variant still needs.

## Attribution

Slice 23 took PostHog out (ADR 0003, amended 2026-11-08): Stepradar now counts reach, comments and tracked-link clicks only, and the UTM parameters below stay for the sponsor's own analytics. The PostHog reader, the probable conversions and "What the product must emit" below are the record of what was built before.

- **Reddit and Hacker News:** drafts link to the sponsor's site directly, with UTM parameters (`utm_source=reddit`, `utm_medium=community`, `utm_content=<draft slug>`). Redirect and shortener domains get filtered or distrusted there.
- **X and LinkedIn:** use `/go/:slug`, which counts clicks exactly (decision 6).
- **Readers who search for the sponsor instead of clicking** are likely the majority. Stepradar reads PostHog's first referring domain (reddit.com, news.ycombinator.com, linkedin.com, t.co) and an optional `heard_about_us` event from the sponsor's signup. These count as probable conversions, reported apart from UTM conversions and labeled so.
- The PostHog reader stays. Discount codes and the Polar reader go (decision 4).

### What the product must emit

Stepradar reads the product's PostHog project. For the full funnel the product sends these events with the person's `$initial_utm_*` properties intact; a product that sends fewer events shows the missing steps as zero.

| Event                  | When                                            | Properties          |
| ---------------------- | ----------------------------------------------- | ------------------- |
| `demo_started`         | the visitor tries the product before signing up | `demo`              |
| `signed_up`            | account created                                 | `provider`, `app`   |
| `trial_started`        | a paid trial begins                             | `plan`              |
| `subscription_started` | first successful payment                        | `plan`, `interval`  |
| `heard_about_us`       | the person answers "where did you hear about us" (optional) | `answer`, the person's words or the option they chose |

Stepradar names a platform from `answer` by its words (Reddit or an r/ name, Hacker News or HN, X or Twitter, LinkedIn); an answer that names another place, or two platforms, is no probable conversion. A person with no initial UTM source who sends no `heard_about_us` still counts when their `$initial_referring_domain` is one of a platform's domains.

Two caveats the report states on screen. PostHog behind a consent banner undercounts UTM-attributed numbers; tracked-link clicks are exact and consent-independent. Attribution is first touch.

## Studio screens

- **Today (home).** From the top:
  1. comments waiting, each with its drafted answer;
  2. reply drafts ranked by freshness and fit, within the budget;
  3. posts due today;
  4. next steps;
  5. failures and checklist.

  A week strip replaces the calendar.
- **Draft card.** Open thread · Copy · I posted it (optional link) · Edit · Skip. HN drafts show talking points, not a paste button.
- **Posted.** Matched items with their numbers, edit share and comment thread.
- **Account page** (replaces the persona page). Chat, communities with their rules, voice, strategy, memory, report.
- **Experiments, Reports, Signals, Checklist, Providers, Agents.** Kept and retargeted. Providers shows each platform reader's capabilities, the web push devices and the last push error.
- **Setup.** The product step stays as it is. Then the operator connects any number of accounts: a handle for Hacker News, X and LinkedIn, and Connect Reddit for each Reddit account. Each account gets its communities and its affiliation line. Onboarding's look, voice and format steps go. "Add account" in the sidebar runs the same step.
- **Removed screens:** episode page (replaced by post page), assets, publish package, script editor, format fields, link-in-bio page.

## Changes checklist

Every slice ends the same way:

1. Run `pnpm quality:fix`, `pnpm quality:check`, `pnpm test` and `pnpm knip`.
2. Run `$cleanup` and the maintainability review (`review`) on the slice's changes, and act on what they find.
3. Reset, push and seed the local backend.
4. Smoke test the new screens in Chrome.
5. Update the plan's Progress.
6. Commit with explicit paths.

### Before slice 0

- [x] Commit the Setup work in progress on its own first (7978fcd). That work is about 40 modified files plus the new `setup.tsx`, `product-fields.tsx` and `shared/workspace.ts`. It touches `docs/plan.md`, `PRODUCT.md`, `CONTEXT.md`, `onboarding.tsx` and `providers.tsx`, which slices 0 and 1 rewrite. CLAUDE.md rules out stash and reset, so this commit is the clean starting point.

### Slice 0: decision and docs

- [x] ADR 0004: the operator posts by hand; video and the runner are removed; one platform reader per platform; no extension in v1. Mark ADR 0001's runner half as superseded.
- [x] `PRODUCT.md`: what it is, who uses it, principles (the operator posts, affiliation stated, community rules win, nothing silent), surfaces.
- [x] `CONTEXT.md`: the glossary changes above.
- [x] `docs/plan.md`: replaced by this plan. The video history stays in git.
- [x] `DESIGN.md`: the overview, the status tints and the identity rule. Each slice rewrites the screens and components it changes, so the video screens leave it with slice 1.
- [x] `CLAUDE.md`: what Stepradar is now. The runner commands and notes leave with the runner in slice 1.

### Slice 1: remove video and the runner

"Stepradar never posts" becomes true in this slice. Without the runner nothing can publish, so a written post or reply waits for the operator as a draft, and an "I posted it" action with an optional link marks it posted: slice 5's manual match in its smallest form. Two commits, each green: video, the runner and discount codes out (the codes were too tangled with the video paths to leave on their own), then the mascot and persona colors out.

- [x] Status machine for posts and replies: idea (posts) or heard (replies), draft, posted, measured, skipped, killed (posts), failed. Only a draft waits on the operator.
- [x] Post kinds become text and thread: an image post needs the producer to render its card. The post kind variants, the planner's rotation, the cadence validator, `postProblems`, the card preview and the seed follow.
- [x] Platforms become X only until slice 3. A persona's format keeps only `platform`, `publishHour` and the cadence; slice 2 moves them onto the account.
- [x] `publications` fold into episodes: `parts`, `url`, `externalId` and `postedAt` on the episode. The bio link and per-publication tracked links go with `/p/:handle`; per-draft links come in slice 11.
- [x] Replies: the auto-send for engaged-first posts, `queued`, `sending`, `dispatchedAt` and the dispatch cron go with `post_reply`.
- [x] Reports, strategy, what works and the goal metrics lose their video branches only; slices 9 and 10 redesign them.
- [x] Root `package.json`, turbo and the workspace drop the runner; `pnpm dev` still boots.

- [x] Delete `apps/runner` and the root `dev:runner` script. Remove the runner from the workspace and turbo config.
- [x] Convex: delete `core/assets.ts`, `core/media.ts`, `internal/media.ts`, `internal/runner.ts`, `private/assets.ts`, `private/media.ts`, `private/publications.ts`, `providers/media/` and `providers/comments/youtube.ts`.
- [x] Convex: delete the runner routes in `http.ts`; the file goes if nothing is left. Delete `RUNNER_TOKEN` from `lib/env.ts`, `private/providers.ts`, `.env.example` and `scripts/local-convex.ts`. Only the runner uses it; the worker calls public functions, and the `/links/*` routes that `.env.example` mentions do not exist.
- [x] Convex: delete `assets.integration.test.ts`, `media.integration.test.ts` and `script.integration.test.ts`. Delete the video cases in `pipeline.integration.test.ts`. `voice.integration.test.ts` stays: it holds the X voice tests, not the spoken voice.
- [x] Convex: cut the video paths from `core/episodes.ts`, `core/formats.ts`, `core/attribution.ts` (the footer), `core/research.ts` (tool-broke problems), `core/experiments.ts` (video dimensions), `internal/agents.ts` (write script, poll video comments) and `internal/schedule.ts`.
- [x] Convex: in `schema.ts`, drop `assets`, `generations` and `runners`, the video fields on personas and episodes, and `jobs.runsOn` and `jobs.aliveAt` with the `by_runtime_status` index.
- [x] Convex: drop the job kinds `produce`, `publish`, `post_reply`, `open_browser`, `design_voice` and `generate_media`, and the dispatch crons.
- [x] Shared: delete `appearance`, `assets`, `beats`, `media` and `publications`, and the runner payloads in `jobs.ts`. Cut `formats.ts` down to the cadence. Drop the video kind in `episode-kinds.ts` and `episode-status.ts`, and the disclosure lines in `platforms.ts`.
- [x] Studio: delete `personas.$personaId_.assets.tsx`, `p.$handle.tsx`, `publish-package.tsx`, `script-editor.tsx` and `lib/assets.ts`. `format-fields.tsx` stays as the X cadence form, and `length-mix-bar.tsx` stays for the X voice page. Cut the video steps from `onboarding.tsx`, the video view from `episodes.$episodeId.tsx`, and the runner status from `__root.tsx`, `providers.tsx` and `use-runner-online.ts`.
- [x] Worker: drop `/p/:handle` and `bioPage`.
- [x] Discount codes (decision 4): delete `core/discounts.ts` and its test, `providers/discounts/`, the `discountCodes` table, the chat's give-code change, the code fields in the persona settings and the episode page, redemptions in the report, `via: 'code'` on conversions, `discountCode` in the PostHog reader, and the `POLAR_*` keys.
- [x] Mascot and persona colors (decision 5): delete `persona-avatar.tsx`, `mascot-motion.ts`, their tests, shared `persona-colors.ts` with its tests, and `personaColorValidator`. Every avatar becomes the account mark (the platform's logo) beside the name or the handle.
- [x] Seed: remove the video data and the discount codes.

### Slice 2: persona → account, episode → post

This slice is mechanical.

- [x] Rename tables, ids, validators, functions, routes (`/accounts/$accountId`, `/posts/$postId`), components and copy.
- [x] Fold the remaining `publications` fields into `posts` (slice 1 did). An account has one platform: `platform`, `publishHour` and `cadence` sit on the account.
- [x] Codegen. Tests green with no behavior change.

### Slice 3: platform readers

The platforms grow from X to Reddit, Hacker News, X and LinkedIn in this slice, and the setup asks which of the operator's own accounts it is (platform, handle, name) instead of having the writer invent one; the readers read the account by that handle.

- [x] `providers/platforms/types.ts`: a `PlatformReader` with a capability per method. A deterministic mock per platform.
- [x] Real Hacker News reader (Algolia and Firebase). An HN account is its username.
- [x] Real Reddit reader. It uses an OAuth web app: `REDDIT_CLIENT_ID`, `REDDIT_CLIENT_SECRET` and `REDDIT_USER_AGENT` on the deployment, plus one refresh token per connected account in `connections`. Connect Reddit sends the operator to Reddit's consent page with the scopes `identity`, `read`, `history` and `privatemessages`. A Convex HTTP route (`/oauth/reddit/callback`) stores the token and returns to the account page. A revoked token becomes a checklist item to connect again.
- [x] X and LinkedIn readers have no capabilities in v1 (decision 3), so every step is manual: pasting a thread, pasting the posted link, and typing counts or leaving them out. The X archive import stays, so the voice can still be learned.
- [x] Remove `providers/signals`, `engagement`, `timeline` and `comments`. Point the researcher, the listener and the history import at the readers.
- [x] Providers page: one row per platform with its capabilities and keys.
- [x] Checklist: "Connect your Reddit account" and similar.
- [x] A `classifier` provider for the listener (relevant or not, intent, reply-worthy, a score with its confidence), with a mock and a Claude Haiku adapter. Typesafe's Jev, a fast schema-bound decision model (early access, hosted only, unbenchmarked in public), is a candidate second adapter: switch to it only after it matches Haiku on about 200 of the operator's labelled threads (operator, 2026-10-22).

### Slice 4: reply loop on every platform

- [x] `communities` table. The listener reads a community's rules when it first meets it and re-reads them weekly.
- [x] Listener per account on platforms with search (Reddit and HN in v1). Generalize `replies`: thread, community, parent, origin `comment`.
- [x] Paste a thread (X and LinkedIn): the link and the text to answer become a heard reply, and the writer drafts it.
- [x] Writer: draft shapes per platform, the voice, the affiliation line and the community rules in the prompt.
- [x] `core/disclosure.ts`: the six ground rules, with tests. Store refuses, rewrites once, then skips with the reason. The sponsor dial caps mentions over seven days.
- [x] Drafts list with Open thread, Copy, I posted it, Edit and Skip. Copy and Open stamp `openedAt`.
- [x] Remove the X-only automation rules that remain (the engaged-first auto-send goes in slice 1).

### Slice 5: match

- [x] `core/match.ts`: candidates from every waiting draft, parent and time first, similarity as the tie-break, edit share on X and LinkedIn only. Tests cover a fully rewritten Reddit reply, two of the operator's comments under one parent, a post without a draft, and a draft never opened from the studio.
- [x] `match` job and cron. A pasted link is fetched and matched. LinkedIn trusts the link.
- [x] The writer reads the account's last five posted texts on every platform, and the average edit share on X and LinkedIn.
- [x] A draft unmatched 48 hours after it was written or opened goes back to waiting and asks for the link.

### Slice 6: comments and notifications

- [x] `comments` and `notifications` tables. `poll_comments` for items posted in the last 7 days, plus mentions.
- [x] Each new comment gets an answer draft, a reply with origin `comment`. When the match sees the operator's reply under a comment, that comment is answered.
- [x] The notifier provider. The mock records a row; the real adapter sends web push from a Node action with `web-push` and the VAPID keys. Batched within 10 minutes. Quiet hours.
- [x] Studio: the manifest, the icons, `public/sw.js` (show the push, focus or open on click), and the "Turn on notifications" button with the iOS Home Screen line.
- [x] `pushSubscriptions` with subscribe and remove mutations. A 404 or 410 deletes the subscription. Providers lists the devices.
- [x] The VAPID keys go in `.env.example`. `scripts/local-convex.ts` generates a local pair.
- [x] An in-app notification list on Today, which is all that shows in mock mode.
- [x] The morning digest as a push.
- [x] The problem log reads repeated questions in comments, as today.

### Slice 7: Today

- [x] The Today page as described above. The week strip replaces the calendar route.
- [x] Sidebar: each account as its platform logo and handle, with what waits on the operator, and Add account.

### Slice 8: post loop

- [x] The planner and the writer for posts per platform and community: Reddit and HN titles, Ask HN and Show HN, X threads, LinkedIn posts.
- [x] Post kinds, including the pain-point question.
- [x] Just-in-time drafts and the last check, kept.
- [x] Chat changes retargeted to posts.

### Slice 9: metrics and reports

- [x] Per-platform counts. Account snapshots with karma and followers.
- [x] Measurement window: 7 days for replies and posts.
- [x] Report: the reach line (karma and followers), the funnel from reach to replies, clicks, signups and paid, and the posted items. Every number says its source.

### Slice 10: experiments, strategy, next steps

- [x] The new dimension catalog and goal metric ladder, with tests.
- [x] Community weights in the strategy review. A removal or ban zeroes the community and opens a checklist item.
- [x] Next steps on Today.

### Slice 11: attribution

- [x] UTM per draft on direct sponsor links for Reddit and HN. `/go/:slug` for X and LinkedIn.
- [x] Probable conversions from the first referring domain and `heard_about_us`, reported apart.
- [x] Update "What the product must emit": add `heard_about_us`.

### Slices 12 to 15: what the pivot left for later (operator, 2026-10-23)

- [x] Slice 12, the debt: the experiments form offers only what a dimension can be decided on; the mock brings Reddit and Hacker News posts their own conversions; a `heard_about_us` answer with a one-letter typo still names its platform; half a Reddit sweep keeps to the account's subreddits; the seed's data apart from its steps.
- [x] Slice 13: one handle can be an account on two platforms; conversions match on the handle and the platform together.
- [x] Slice 14: the posting time dimension.
- [x] Slice 15: how a post or a reply went out, one `posted` field instead of five optional ones.

### Slice 16: a forum as a fifth platform (operator, 2026-10-23)

The operator asked to take part on product forums such as the n8n and Zapier communities, as a full platform rather than a signal source only.

- [x] `forum` platform: an account is the operator's username on one forum, found at setup from any of its addresses. Its links, its handle and its utm_medium (the forum's host) are read against that forum (ADR 0003 amended).
- [x] A forum's categories are its communities, placed, weighed and swept like subreddits; drafts are rewritten in the operator's words, as on Reddit.
- [x] The Discourse reader: search, the account's topics and replies, the comments under them, their reads, likes and replies, the account's likes, and each category's rules from the forum's guidelines. A forum on other software reads nothing.
- [x] The match finds a reply to a topic posted under any post of it; a comment is said where its item was when the reader does not say.
- [x] Studio: the platform chip and the forum address in setup, the forum named on every page that has the account.

### Slice 17: a new operator knows what to do first (operator, 2026-10-23)

The operator asked whether a new user knows what to do. The read found the setup clear and the days after it thin: a new Reddit or forum account planned no post for up to two weeks without a word, Today had nothing to say on day one, the welcome sent the operator to a Providers page field that does not exist, and a missing key reached the screen as "Server Error".

- [x] A Reddit or Discourse forum account's first plan, which waits for a community the listener has met, is made once a sweep (or a pasted thread) has stored the communities it met, and again once the operator looks at the only community that removed something. Where an account's posts can go is one shared rule (`postPlacingOf`): anywhere from the start, only in a met community, or nowhere on a forum Stepradar cannot read. The writer's plan, Plan this week, the account page and the setup say why an account plans no post. Today's Plan this week plans every account that can in one request and counts the ones that do not.
- [x] A new account's first checklist items: its bio on its profile, with the page that edits it, and its voice where its own posts can come in, closed once the voice is learned and opened again when Clear history takes it.
- [x] A next step, and so the morning digest, asks for a new account's first post while nothing of it has gone out.
- [x] The welcome says where keys go and which one real mode lacks; a missing key is refused by name; the setup's hints say what the handle, the pillars, the bio, the affiliation line and the sponsor dial do.

### Slice 18: what worked in the niche (operator, 2026-10-23)

The operator asked for posts that repeat what did well ("someone asks anything and gets nice engagement: Stepradar checks it and proposes an experiment to post similar things") and for one post that gathers similar questions and answers them, on Reddit, X and the rest.

- [x] Standouts: among the unused thread signals, the ones that moved at least twice the median of the others of their source. Round-ups: at least four questions whose topics name one pillar. A thread that names the sponsor is in neither: it is one to answer.
- [x] A post's basis: the standout it is modeled on, or the questions it rounds up, kept on the post. The writer takes a standout's topic and shape, never its words (a draft that repeats more than half of it goes back), and answers a round-up's questions from the account's own work, naming no one who asked.
- [x] The Post model dimension: As planned against Modeled on what worked. It starts only once something stood out; under a test a modeled post takes the next standout, and with none left the turn goes to the control. A post counts under the variant it is, and the analyst stops a test whose modeled variant got nothing for 14 days. Today proposes the test while the account is free to run one.
- [x] A weekly round-up in the first evergreen full post that answers, tells or shares (on X a thread), never on Hacker News. Only evergreen posts are drawn from what worked: a reactive post keeps its signal.
- [x] The post page shows what a post is drawn from.

Not built, by the ground rules: two of the operator's accounts staging a conversation, one asking and another answering with the sponsor (rules 2 and 5; Reddit and X ban it as coordinated inauthentic behavior). The honest form already exists: an account asks a real question in its own name and answers it later with its affiliation line.

### Slices 19 to 21: guiding toward more users (operator, 2026-10-23)

The operator asked for every idea that brings engagement or exposure, and that Stepradar always guide toward more users: "posting consistently, analytics focused, experiments". Built in three slices, on the mechanisms already there.

Slice 19, what the numbers say next:
- [x] Consistency: each account's posts due this week (at their hour) against the ones that went out; a next step once it fell behind, the week on the account page, four weeks on the report.
- [x] The leak: the funnel step whose rate fell under 60% of the 28 days before, or let nothing through, read against the account's own previous window, since reach is counted differently on each platform and most workspaces have one account per platform. The click step reads only posts with a tracked link. Today and the report say whose it is to fix; a click leak aims the strategy review at a hook or call to action test it can decide past reach.
- [x] The growth line: each account's signups and paid of the last seven days against the seven before, with the test it runs, at the bottom of Today, and last calendar week in the Monday digest.

Slice 20, reach:
- [x] A push for a rising thread: kept, under two hours old, five comments or more at ten an hour.
- [x] A bio link per account, with `utm_campaign=bio`, on the bio checklist item and the account page.

Slice 21, content:
- [x] What brought users, reworked: another account's post on another platform with the most paid, then signups, reworked once a week in an evergreen post.
- [x] Open problems keep their score and do not age out, so each gets a post while it is open.
- [x] A launch: one post per account on the day the operator picks, a Show HN on Hacker News, only where community rules allow self-promotion elsewhere.

### Slice 22: the judge (operator, 2026-10-23)

The operator asked for an agent that judges each post before it goes out: "why should someone comment, like, read and follow", with good reasons for people to engage, "not why we should post it", and not from how other posts did but from "how we think human brain works".

- [x] A fourth agent, the judge, reads every written post as one of its readers would and answers why they would read on, comment, like and follow, each naming what in the post gives it, or none.
- [x] A post engages with a reason to read on and to comment, and to like or to follow. When a post's first judgment falls short, the post goes back to the writer at once with what is missing; a later judgment only says so.
- [x] The operator's edit is judged again and never sent back; a judgment that fails leaves the draft as it was.
- [x] The post page shows each answer and the fix; the post card says what readers have no reason to do.

### Slice 23: PostHog out (operator, 2026-11-08)

The operator chose to remove PostHog entirely rather than make it optional: one key fewer, and real mode without it failed every daily metrics pull before a post was closed or an experiment decided.

- [x] No analytics provider, no `conversions` or `probableConversions` tables, no `pull_probable` job; the workspace keeps no value per paying customer or currency, and the setup no longer asks for them.
- [x] The funnel is reach, comments and clicks; the goal metric ladder is clicks, then reach; "what works" and the pillar weights rank by clicks per reach, then reach per post; communities by reach per post.
- [x] The goal (now "People who find <sponsor>"), the goal note, the growth line and the Monday digest say the clicks and the karma or followers gained, against the span before.
- [x] The leak keeps its click step only. The reworked post, which was chosen by the users it brought, is gone with them.
- [x] The tracked links and their UTM parameters stay, so the sponsor's own analytics can still attribute.

### Slice 24: keys in the studio (operator, 2026-11-08)

The operator asked to bring their own keys in the dashboard instead of setting them on the Convex deployment, and for the setup to ask for them.

- [x] The Anthropic key and the Reddit app's keys are stored write-only in the database (ADR 0005); the real adapters read them there, and a missing one is refused by name as before.
- [x] The setup asks for the Anthropic key, which can wait; the Providers page sets, replaces and removes each key and shows only its last four characters.
- [x] `PROVIDERS_MODE`, the VAPID keys and `CONVEX_SITE_URL` stay on the deployment.

### Slice 25: a forum sweep reads every new topic (operator, 2026-11-15)

The first real sweeps of four forum accounts (the n8n Community, the Make Community, the Softr Community and the Bubble Forum) found almost nothing: the listener searched each pillar as a phrase, every word of which Discourse must find, so "Client onboarding inside portals" matched no topic of the day. The operator chose to read the latest topics over short search terms.

- [x] On a Discourse forum a search reads every topic started since the query's time, newest first, with no term, and the classifier judges which are worth answering. A found topic names no pillar.
- [x] A topic from earlier on the day the query starts is left out: Discourse filters by the day only.

### Slice 26: one missing key stops only its platform's research (operator, 2026-11-15)

The researcher's poll searches every platform for every account, so in real mode without the Reddit app's keys every account's `poll_signals` failed, the forum accounts' too, and no account got signals or post ideas. Short search terms for Reddit and Hacker News were measured first and set aside: on Hacker News neither the pillars nor short terms found Formstep's niche (0 stories in a week for most; "form builder" and "n8n" matched loosely), and Reddit refuses an unsigned search, so it waits for the keys.

- [x] In real mode a poll leaves out a platform whose reader's keys are not set, and its result names the platform and the keys (`unread`); the other platforms and the search suggestions are still read. Nothing stands in for the platform left out (ADR 0002), and a sweep or a connection on that platform's own account is still refused by the missing key's name.

### Slice 27: a pasted Reddit thread carries its subreddit's rules (operator, 2026-11-15)

Reddit's API now needs Reddit's approval (the Responsible Builder Policy, 2025-11-11), so the operator paused their Reddit account and asked for threads to be found in a browser and pasted. A pasted thread was refused while its subreddit's rules could not be read, and without the app's keys they never can.

- [x] A pasted thread may carry its community's rules, copied from the community's page; they are read and stored as the reader's read would be, and the refusal for rules Stepradar cannot read says to paste them. Rules with a thread that names no community are refused. The paste form asks for them on Reddit accounts.

### Slice 28: drafts that read like a person (operator, 2026-11-15)

The operator found the drafts read as machine-written and pointed at the humanizer skill in the Formstep repo. The writer's prompts said nothing about how to write, and the first n8n draft opened on an experience the account never had ("One failure mode I got paged for"), taken from its own bible.

- [x] Every post and reply is written to shared `WRITING_RULES`, condensed from the humanizer (MIT, Siqi Chen): the point first, no invented experience or habit, short varied sentences, none of its structural tells, no dashes, no stock words or chatbot phrases.
- [x] Shared `writingTells` finds the tells a careful writer almost never makes on purpose (dashes outside code, chatbot phrases, staged openers, "not just X but Y", a short list of stock words), leaving the affiliation line alone. A draft that shows one goes back once with them named; tells left in the second draft stay for the operator to edit and never drop the draft.
- [x] A proposed bible gives the account no backstory to claim. The n8n and Make accounts' bibles lost the sentences that gave them one.

### Slice 29: research that stays on the niche, and readers that say why they cannot read (operator, 2026-11-15)

The operator asked for Stepradar to be used and made to make sense. Used on the real Formstep workspace, Today proposed modeling posts on an n8n outage thread ("Service temporarily unavailable"), twice; the forum research stored every topic of every forum on every account; every ten minutes the match failed on "n8n Community has no user named onurhkb", a user that exists; the Hacker News search failed every poll on a story with no link; and the account header read "No reads read".

- [x] The researcher reads 20 threads a place and the classifier keeps the ones on the account's niche; the rest are stored dismissed, so each thread is judged once. A forum's signal is named by its forum too, since every forum numbers its topics from 1.
- [x] A Discourse reader that cannot read a user's posts says whether the user does not exist or hides their profile, and what to do.
- [x] The Hacker News search reads a story that leaves out its link or its counts.
- [x] The account header says "Nothing measured yet" until a number is read.

### Slice 30: days with posts, or none (operator, 2026-11-15)

Every account posted at least once a day, so four forum accounts asked for four posts a day, which a product's forum reads as advertising. The operator asked for fewer, and for posting to be optional.

- [x] A cadence names its days a week with posts (`postDays`, 0 to 7) on fixed weekdays (shared `POST_WEEKDAYS`: two are Tuesday and Thursday), and `postsPerDay` posts on each. Zero is an account that only drafts replies: it plans nothing and says so (`POSTING_OFF`).
- [x] A new Reddit or forum account posts two days a week, a Hacker News account one; X and LinkedIn every day.
- [x] Lowering the days or the posts a day drops the ideas from today on that no longer fit, and frees their signals; a written post stays.
- [x] The settings pick the days, the profile says them in words (`cadenceText`), the accounts list in a few.

### Slice 31: bios that claim nothing, and a niche that names the readers (operator, 2026-11-16)

Every live account's niche was "Workflows for Formstep", the sponsor's name rather than what its readers talk about, and the classifier judges every thread against it. The proposed bios claimed fixes and tests the operator never made ("I fix the n8n intake workflows that break at 2am"), and the checklist kept quoting a bio after it changed.

- [x] The account proposal is held to the writing rules (shared `WRITING_RULES`), and its bio says what the account helps with and for whom, claiming no clients, years, fixes, tests or results.
- [x] The niche field says what a niche is, on the setup and on the profile (`NICHE_HINT`).
- [x] A new bio rewords the open checklist item that quotes the old one (core/checklist.ts `rewordBioItem`).

### Slice 32: a product profile to search with (operator, 2026-11-16)

The operator asked what to take from Bazzly, a Reddit tool that posts through rented accounts and buys upvotes, with forums as the focus. What it does that Stepradar may do too is find threads; the first thing taken is the profile it builds from the product's website. Slices 25, 26 and 29 had found that a pillar's words match almost nothing, and the workspace knew only the product's name, website and pitch.

- [x] The product profile (CONTEXT.md): the sponsor's competitors and search terms on the workspace, each list within its limits (shared `SPONSOR_PROFILE_LIMITS`) and free to stay empty.
- [x] The writer proposes it from the product and its website, read once as a visitor without JavaScript (`providers/site`) and never stored; a website that cannot be read says why, and the proposal then rests on the name and the pitch. A proposal is made to fit; what the operator types is refused instead.
- [x] A search asks for the search terms and the competitors in a query of its own after the account's pillars, each with its own limit (`searchTermGroups`), in the listener's sweep and the researcher's poll. A reader that ignores the terms (Discourse) is asked once, so the profile changes nothing on a Discourse forum.
- [x] The setup asks for it in a step of its own after the key; the Providers page edits it under Your product.

Built, measured and taken out: the profile's pain points, and the classifier reading them and the competitors. The classifier already keeps a competitor's thread and a pain point's from the pitch, and with the profile it kept fewer threads on every forum (Progress).

Not taken, by ADR 0004 and the ground rules: rented accounts that recommend the product as its users, bought upvotes, and posts ordered with supporting comments.

### Slice 33: signals that show, stay on the account's place, and feed a post (operator, 2026-11-16)

The operator asked for a smoke test of the signals and their use on live data. Every forum signal was cold: a thread's score is its reach plus twice its comments, a forum topic's median is 6, and freshness, which ranks every source and leaves anything under 25 out of the planner, read it as if it were out of 100. The four forum accounts each held the other forums' threads, read against the niche they had before slice 31, and the search suggestions came in unread ("client intake specialist salary").

- [x] Freshness weighs a thread's score against what is usual where it was posted (shared `signalFreshness`), so a usual forum topic and a usual Reddit thread both count 50; the stored score stays the source's own, for the standout rule.
- [x] An account on a product's forum researches its own forum and the open platforms, not the workspace's other forums, which are about other products; any other account reads them all.
- [x] A found thread or search suggestion is kept only when the classifier reads it relevant and fits it at 0.4 or more: its yes or no flips from read to read at the edge, where its score stays low. Suggestions are read like threads, and one that only gives the term back is left out.
- [x] A new niche or new pillars read the account's found signals still new again (`rejudge_signals`); a dismissed one stays dismissed.
- [x] The day's reply budget goes to the waiting threads by rank (shared `draftRank`), not to the ones heard first.
- [x] A draft that announces itself ("This post gives") or runs a paragraph past 600 characters is sent back once (shared `writingTells`).

### Slices 41 to 44: signals and drafts, nothing else (ADR 0008, operator, 2026-11-17)

The operator asked for a review of what Stepradar does, then for everything it recommended. On the live workspace, after ADR 0007, 19 sweeps of the n8n and Make forums read 135 threads and kept none, the one switcher found was a job post, the Reddit account never listened, and none of 23 replies was posted.

**Slice 41: what the review found broken.**

- [x] A waiting draft goes stale when its thread does: the later of a day after it was written and the end of its thread's freshness (a forum topic's three days); a pasted thread's draft keeps a day after it was written or opened only.
- [x] A switcher carries the words of the post that show they are stuck; a quote not in the post leaves the thread without a switcher.
- [x] A post that offers work or hires (for hire, hiring, a job ad) is dropped before the classifier reads it.
- [x] Skip says why (not a customer, wrong place, already answered, other), and the classifier reads the account's last threads the operator kept or turned down as examples.
- [x] A found thread kept at 0.85 or more that asks for a recommendation, or names the sponsor or a competitor, is pushed at once.
- [x] The drafts heard before ADR 0007 that the operator did not pick are let go, with that reason; so is the job post's switcher.

**Slice 42: signals and drafts only.**

- [x] ADR 0008; CONTEXT.md, PRODUCT.md and CLAUDE.md say a signal is a found thread with a customer in it or a switcher.
- [x] Out: posts and everything that plans, writes, judges, launches or links them; reports, snapshots, the growth line, what works; the strategy review, the journal, goal notes and learnings; the researcher's signals and its brief and problem log; the agents' discussion; the chat and directives; the sponsor dial's ramp.
- [x] The account's rules and facts are one list the writer reads; active directives carried over.
- [x] A one-off migration clears the live rows and fields first.

**Slice 43: a web search that finds buyers anywhere.**

- [x] A web search provider on the operator's key (mock and real), asked once a day per account within a cap of queries.
- [x] Queries from the product profile: each competitor with the words of someone choosing or leaving one, and the search terms.
- [x] Reddit threads found that way are signals that wait for a paste; forum threads are read whole through their reader (Hacker News keeps its own search, so the web search does not look there).
- [x] A thread that ranks for a query is worth answering however old, while it takes answers.
- [x] A missing key stops only the web search, said once on the checklist.

**Slice 44: where to listen.**

- [x] A community finder: the web search asks the profile's queries everywhere, the classifier reads what comes back, and the communities are ranked by the buyers found there, to add to an account.

### Slices 45 to 48: what the smoke test found (operator, 2026-11-17)

The operator asked for a smoke test and a review of the product's value, then for every fix it named. Read live that morning: 23 drafts, none posted; 39 forum sweeps since the evening before read 218 threads, about 21 of them different, and kept none; one switcher; no device for push; the web search and the community finder never ran, since the Serper key is not set and the Reddit account is paused.

**Slice 45: a thread is read once, and what was read shows.**

- [x] A found thread the classifier drops is remembered per account (`droppedThreads`, CONTEXT.md "Dropped thread"): a day past its search's freshness, thirty days for one the web search found. The sweep hands the forum reader the ids, which skips them before reading a topic whole; the web search skips them before reading or classifying. Only the classifier's drop is remembered: a thread held back by unread rules or the sweep's limit, a comment and a mention come back.
- [x] A found thread is answered once per topic on a forum (core `threadHasReply`), not once per post; a comment keeps its own.
- [x] The replies page lists the dropped threads with why, and Draft a reply on any of them; Today's lead says what the listeners read, kept and dropped in the last day; the account page's Listening row says what the last sweep read and kept; every job list says what each job did, and a job that did nothing (a missing key) is amber, not green.
- [x] A forum that limits a visitor's reads fails the sweep with a refusal, not a stack.

**Slice 46: the checklist asks what matters first, and Find comes before accounts.**

- [x] Checklist items are listed by what they hold back (shared `byChecklistRank`): a key, then a connection, then the rest; Today's alert names the first.
- [x] No bio or voice item: the bio is a hint on the account's profile with a link to it, and the voice is learned on its page. The example posts, read by no writer since slice 42, are gone.
- [x] The community finder runs for the product alone, before any account exists, and the setup's accounts step opens with it.

**Slice 47: trims.**

- [x] Out: the Agents page and its role index, the content pillars (the listener's own query asks what is new on a forum and nothing elsewhere; the profile's query asks the rest), and the morning digest in Today's in-app list.

**Slice 48: what read confusingly.**

- [x] A comment let go and then picked by pasting it is the comment's again, so Today lists it under Comments; the draft hints say to put what was posted in the box above, a community whose rules say nothing reads so, and Today's tabs sit two by two on a phone with short labels.

### Slices 50 to 56: local, on the operator's Claude session, posting on one click (ADR 0009, operator, 2026-11-23)

The operator asked for Stepradar to run on their Claude subscription the way design-in-browser hands work to a session, to read Reddit through the browser as other tools do, and to become a business other Claude Code users install on their own machines. Reddit has never listened (ADR 0008), and every model call is billed on the Anthropic key.

**Slice 50: spike, nothing kept.**

- [x] Does Convex's local mode run Stepradar's functions, crons and HTTP actions without Docker? Yes: `convex dev --configure new --dev-deployment local` in a throwaway worktree pushed every table and function in 719 ms on a backend binary it downloaded, the Reddit callback route answered over HTTP, and the ten-minute `push due notifications` cron ran. With the CLI logged in, it registers the project in the operator's Convex team, so slice 56 has to find how an install runs without a Convex login.
- [x] Can code in the operator's signed-in Chrome read `/r/<sub>/new` and a thread whole, where the backend gets 403? Read only, one public subreddit. Claude in Chrome refuses reddit.com ("This site is not allowed due to safety restrictions"), so the operator's Claude session can never be the browser on Reddit: only Stepradar's own extension can. A throwaway extension in the operator's signed-in Chrome 157 found: `/api/me.json` answers 200, but every `.json` listing answers 403 HTML, on www and old.reddit, with cookies or without, and even fetched from a reddit.com page. A subreddit's page opened in a background tab renders its posts as `shreddit-post` elements with the title, permalink, author, time and comment count, but only the first three, and scrolling a background tab loads no more. A thread opened in a tab renders its comments (9 of 10, each with author and text) within a second. Every page load calls `svc/shreddit/update-recaptcha`, so Reddit scores each view. Plain GETs of old.reddit's HTML from the extension, with no tab, answer 200 in under a second: `/r/n8n/new/` lists 25 posts (`.thing[data-fullname]` with time, comment count and author), about three days of r/n8n, with a next page; a thread's page holds its text and its comments with their authors (9 of 9 read); a sitewide search for a term, newest first, lists 25 posts; the rules page answers 200, its rules not yet found by the probe's selector. www.reddit's HTML holds three posts, and its next-page partial none. Half an hour and about twenty fetches later, every plain GET of old.reddit from the extension, with cookies or without, page or RSS, got Reddit's "Welcome to Reddit" JavaScript challenge instead (339 KB, no posts), while the same page opened in a tab listed r/n8n as usual: a fetch cannot pass the challenge and a page load does. Read in background tabs, signed in, three seconds apart: `/r/n8n/new/` rendered 25 posts, each `.thing` carrying its id (`t3_…`, the id a pasted Reddit link gets), author, time, comment count, score and subreddit in its `data-` attributes, and no post's text; a thread's page held its text and 10 of 10 comments with their authors; the rules page held its rules as 11 `.subreddit-rule-item`. The three pages, with the operator's name and session tokens taken out, are kept for the parser's tests.
- [x] What each answer changes in slices 51 to 56: the extension reads Reddit by opening old.reddit's pages in a background tab, a few seconds apart, and reading what they rendered; a plain fetch meets Reddit's challenge within minutes. Old.reddit's listing shows titles only, so a new post is read whole from its own page. A `read_subreddit` request reads a subreddit's newest page and follows the next page until it meets a post read before. Old.reddit's search, by the product profile's queries, can stand in for the web search on Reddit (a later slice). Slice 56 needs a Convex install that asks for no Convex login.

**Slice 51: requests, and Reddit listens through the extension.** Built as 51a, the backend, and 51b, the extension and the studio.

- [x] A `requests` table (CONTEXT.md "Request"): the account, what the extension is asked, and a status that holds the answer, checked against the kind's schema; claimed once over HTTP actions with a token the studio makes (51a).
- [x] The subreddits a Reddit account listens in, listed by the operator; in real mode the sweep asks the extension to read each one, with the threads dropped or answered before, and the rules where they are not fresh (51a).
- [x] An answer is heard as a listen job of its own, like a forum sweep's, on the Anthropic key for now (51a).
- [x] The extension (Manifest V3): the token, the backend's address, and a schedule that claims `read_subreddit` and reads the subreddit in tabs of its own window (51b).
- [x] The studio: the subreddits on the account's page, the token, and when the extension last claimed a request (51b).

**Slice 52: a Reddit thread read whole.**

- [x] `read_thread`: a Reddit thread the web search found is read whole by the extension, so the writer drafts from it without a paste and its author can be a switcher. (A sweep's posts are read whole already, slice 51.)

**Slice 53: Submit.**

- [x] Submit on a reply queues `post_reply`; the extension posts the approved text, reads the comment back and answers with its permalink; the reply is posted, with its link, and the match has nothing to find.
- [x] The guards of ADR 0009, decision 5: disclosure on the edited text, a daily cap per community, one post per reply, the text read back compared.
- [x] Before Submit exists: the studio has no sign-in, so check whether a page on another origin can call the local backend's public functions; if it can, a hostile page could press Submit, and the backend needs a guard first.
- [x] Posting, posted and failed show on the reply; a failure says Reddit's words.
- [x] `CLAUDE.md`, `PRODUCT.md`, `CONTEXT.md` and the platform reader's "nothing here posts" say Stepradar posts on one click.

**Slice 54: Today in Claude Code.**

- [x] A Claude Code plugin with an MCP server and a skill: what waits on Today, a reply's thread and draft, and let go, skip and paste from the session.

**Slice 55: the session as the language model.**

- [x] The classifier, the writer and the judge ask the session through requests when the workspace says so; the Anthropic key stays as the other mode, never a fallback.
- [x] The listener, the writer and the voice become steps that wait on a request's answer instead of one action.

**Slice 56: one install.**

- [x] One command runs the backend and the studio; migrations run on start; each piece says its protocol version and refuses a peer it does not speak to.

### Slices 57 to 62: two platforms, the session, an inbox (ADR 0010, operator, 2026-11-23)

The operator asked for Stepradar to be simplified: no Reddit API keys, a simpler studio, what will probably not be needed taken out, a setup that goes step by step, and the studio redesigned as an inbox. Read live that day: two forum accounts and a paused Reddit account, nothing on Hacker News, X or LinkedIn, no reply posted, no Reddit connection, no Serper key, one push device, no voice learned, no rule written.

**Slice 57: the decision.**

- [x] ADR 0010; `CONTEXT.md`, `PRODUCT.md` and `CLAUDE.md` say two platforms, the session, the inbox.

**Slice 58: what goes on the backend.**

- [ ] Hacker News, X and LinkedIn: their readers, draft shapes, link parsers, platform chips, the X archive import and their seed rows.
- [ ] The web search: Serper, the daily pass, the community finder, the unread status and the snippet threads; `read_thread` stays for the comments.
- [ ] Paste a thread: the action, the MCP tool, the pasted origin.
- [ ] Reddit's OAuth app: its keys, `connections`, the callback route, Connect Reddit; Reddit mentions and history.
- [ ] The Anthropic key mode and `providerKeys`: the session is the only model in real mode.
- [ ] The voice and history: `accountItems` (where only the history reads it), `accountCounts`, the voice job, the voice fields.
- [ ] Notifications: web push, devices, quiet hours, the digest, the rising-thread push, the notification list.
- [ ] The account profile becomes handle, niche, tone, affiliation line and reply budget; the sponsor dial is fixed at a tenth; the reply budget counts from the computer's midnight. Rules and facts lose retired.
- [x] The checklist and the next steps become blockers.
- [ ] A one-off migration clears the live rows and fields before the schema drops them.

**Slice 59: Reddit comments through the extension.**

- [x] For a week after a Reddit reply is posted, the extension reads its thread every few hours, and an answer under the operator's comment is a comment with a drafted answer.

**Slice 60: the inbox.**

- [x] Today becomes the inbox: one list, blockers first, then drafts, comments and switchers by when they go stale, with filters by kind and account; the open item beside it, the judge's sentence and the draft first, the thread folded; a status strip with the extension, the session and the last sweep.

**Slice 61: one account page and settings.**

- [x] An account has one page: profile, where it listens, rules and facts, posted in the last 14 days, read and not kept, pause and delete. Every save says it saved.
- [x] Settings replaces Providers: the product, the session, the extension.

**Slice 62: the setup, step by step.**

- [ ] Product, Claude Code, the extension (skipped for a forum-only operator), the account, where it listens, a first listen, each checked before the next and resumed where the operator stopped.

### Later

- [x] Evergreen threads that rank on a search engine, found with a `site:` search for the profile's terms (proposed, slice 32): slice 43.
- [ ] Proposed from the same read of Bazzly: a community finder at setup (slice 44), the classifier's score and reason on a draft with a minimum per account, a daily cap per community, a removal check by a logged-out read, and a read-only MCP over Today.
- [ ] The X real reader, once the tier is chosen (decision 3 stands, operator, 2026-10-23).
- [x] The Chrome extension (its own ADR): ADR 0009, slices 51 to 53.

Roughly a quarter of today's code is deleted. Most of the rest is renamed or generalized: signals, research, the listener and replies, experiments, strategy, memory, the journal, chat, the checklist, attribution, PostHog and the reports carry over.

## Decisions (operator, 2026-10-22)

1. **Notifications are web push** from the studio, to the phone and the laptop.
2. **Only the operator's own accounts**, and any of them can be connected: several platforms, and several accounts on one platform. There are no other people in the workspace.
3. **X runs by hand in v1**, like LinkedIn, until an X API tier is chosen.
4. **No discount codes.** The codes, Polar and redemptions go.
5. **An account shows as its platform's logo and its handle.** The mascot and the persona colors go.
6. **Short links stay:** `/go/:slug` on X and LinkedIn, and direct UTM links on Reddit and HN.

## Progress

- Before slice 0: done (7978fcd).
- Slice 0: done (206397f). Docs only, so `$cleanup` and the review had no TypeScript to read.
- Slice 1: done (fd41168 video, the runner and discount codes out; cfeaa64 the mascot and persona colors out; 802571b the cleanup; 7e37d16 the review). Tests went from 539 to 336: the video, runner, discount-code and mascot suites left with their code, as did the tests of the dead goal-metric and publish-hour helpers. Smoke-tested on the seed: a draft and a reply each marked posted, edited and with an X link, a non-X link refused as typed, and Skip from the post page.
- Slice 2: done (81de8a3 a post's parts flattened; ded4f4d persona to account and episode to post; 30d597a one platform per account; 2e9f6aa `internal/agents.ts` split into researcher, writer, analyst and chat; 094453f the copy; c26641c the cleanup; d7f79cb and d913ee7 the review: a job's weekStart and topic became typed columns in place of its payload, and each agent module owns the reads only it uses). Tests went from 336 to 335: the beat URL helper's test left with the helper. Smoke-tested on a reseeded backend: plan_week, poll_signals, poll_comments, pull_metrics, review_strategy and a rewrite's write_post ran to done, a research brief asked in the chat came back, and the onboarding cadence fields and the voice page render.

- Slice 3: done (d759da6 four platforms; 3fd0195 the setup asks for the operator's own account; e5dccdb one platform reader per platform; 87fe8b1 the Hacker News reader; 449b0a8 the Reddit connection; 681a9ba the connected Reddit reader; 7f0f6f1 the classifier; 45786c5 the cleanup; 2f31b14 the review). Tests went from 335 to 364 (449b0a8 and 681a9ba say 365 and 370 in their messages; they had 353 and 356). Smoke-tested on a reseeded backend: a Hacker News and a Reddit account created through the setup, a dotted handle refused for Hacker News, Reddit's connect item without a checkbox and Connect in mock mode, the history import and the comment poll through the readers, a listener sweep with the classifier's read on each reply, and the Providers page's reader rows. The Hacker News reader read a public account live once.
- Slice 4: done (e427013 a reply answers a thread on any platform; ed80fe5 the listener searches Reddit and Hacker News; 79246f6 communities and their rules; 97eacae a connected Reddit account's mentions; b3fd1b0 each platform's draft shape under the ground rules in `core/disclosure.ts`; 16a6a30 paste a thread; 89bc4a6 the drafts with Open thread and Copy; ae8b570 the copy; cad0262 the cleanup; c390e6e, edb53fb, a243505 and 9a37569 the review). The review found the dial passed when one sweep wrote several drafts naming the sponsor, a pasted thread waited behind the day's budget and was written without its community's rules, a pasted Reddit comment link answered the post above it, and a pasted thread was stored as written by "someone" with no reach and the paste's time. Tests went from 364 to 382. Smoke-tested on the local backend in mock mode: a Hacker News sweep that read the guidelines once and wrote talking points, a Reddit sweep that read its communities' rules, a LinkedIn paste, a pasted Hacker News thread shown without an author or a time and first under Waiting for you, and an X sweep within the day's budget.
- Slice 5: done (85ff33a a reader's items say what they answer, their link and community, and since when; 0828c0e the match rules; 5ae68eb the match job; e6b1443 the writers read what went out; a354e37 the cleanup; 6848d74 the review). The review found that a reply marked posted without a link went back to waiting on a check the schedule never reached, and over replies the match had never looked for; that a post matched any post of the operator's planned day; that an item could be stored both on a draft and as posted without one; and that the match could overwrite a link the operator gave meanwhile. So, against the plan's words: only a draft waits again (a reply marked posted stays posted, and the match fills in its id when it sees the comment); a draft the operator opened asks for its link after two days and goes stale after a week, one never opened after a day; a post is found by its link only; every item a reader lists joins `accountPosts`, and a reply or post points at its item by id, so "posted without a draft" is an item no draft points at; the job reads the platform, then one mutation matches and stores. A reply's and a post's text stay "the draft, then what went out" instead of a separate `postedText`. Tests went from 382 to 396. Smoke-tested on the local backend in mock mode: the match ran from the cron and by hand on the Hacker News and X accounts without errors; the mock reader cannot know what the operator posted, so no draft is matched there, and the integration tests drive the rules with chosen items.
- Slice 6: done (c29c175 the comment poll and its answers; 2eb8a48 the notifier, notifications, quiet hours and the digest; 3558316 the installable studio, the button, the devices and the list; 09e4cb8 the cleanup; b0af814, 0136e26 and b3b2536 the review). The review found that a comment could lose its answer for good when the pass that first stored it failed, that comments under the operator's own posts lost their community, that a night's comments woke the operator with one push per poll, that the digest went out at 06:30 UTC whatever the timezone, and that a device removed during a push sent it again to every device. So: every poll drafts answers for each waiting comment that has none, from the stored rows; a comment keeps the community the platform names; a comment notification held in the quiet hours takes in the later ones; the digest goes out at 07:00 in each account's timezone. Against the plan's words, a comment is new, answered or dismissed: its status follows its answer (a draft passed on or gone stale lets it go), there is no "seen", and one first read after it is too old to answer is let go at once. The listener only searches; mentions come with the comments. A thread under the account's own post that asks about the sponsor is answered under the ground rules instead of being passed on. The local Convex container calls itself back through the host's port (`docker-compose.yml`), since a Node action reaches the backend at its public origin. Tests went from 396 to 407. Smoke-tested on the local backend in mock mode: the comment poll from the cron, answer drafts written first, the digest recorded without a push, quiet hours set and turned off on Providers, `/sw.js` served, the notification list on the calendar. No push reached a real device: the web-push path is tested with the push service stubbed (a device that takes it, one gone, one failing, a missing key).
- Slice 7: done (8b66c5d one reply editor; c5529d4 Today's query and Let it go; 97621d0 Today replaces the calendar; 4ed35d3 the sidebar by handle; 9297f24 an account's handle and platform fixed, the demo's X handles valid; da60260 the cleanup; e9c22ad and 3c93fed the review). The review found that a comment let go while a poll judged it came back with a draft, that Today picked its drafts by origin (missing a mention's draft with no comment row, showing a pasted reply to a waiting comment twice), that a comment no answer reached waited forever, and that Today read every post of every account to find the failed ones. So: a pass stores no answer for a comment that no longer waits; every draft shows once, an answer with its comment; a comment past its freshness with no answer is let go at the next poll; Today reads the failed posts and the checklist by status. A waiting comment says where its answer stands, the ones closest to going cold first. Tests went from 407 to 410. Smoke-tested in the studio on the local backend in mock mode: Today with its comments, drafts, posts due, notifications, the week strip and the overview, and the account settings saved without the handle and the platform. The local data keeps its dotted X handles until a reseed.
- Slice 8: done (b68dfdf each post planned where it goes, under that place's rules; 480fc0c each post written in its platform's shape and limits; 53f7c14 a post card says where the post goes; 421ea73 a post found without a link; a32cbf6 the cleanup; 36ef393, 90e4408, 6dee89e, 03df2c6 and 15b3fcc the review). The review found that the plan chose the sponsored slots before placing them, so a sponsored slot on Ask HN or in a subreddit that forbids self-promotion lost the sponsor and the week fell short of the dial; that the talking-points rule held the words the operator posted on Hacker News; that a subreddit whose rules were read again after the plan still got the sponsor; that the sponsor check read the title on X and LinkedIn, where no title is posted; that a post found on X kept the drafted words; that the match never ran on an account with only a post draft waiting, and read every draft in the workspace; that "Waiting on you" told the operator to post Reddit bodies and talking points as they stand; and that the settings form hid a thread listed on a platform other than X, then refused to save it. So: each slot is placed first and the sponsor goes to the slots whose place allows it, shows first; the writer is held to its shape and what is posted to the platform's rules; the writer checks the place again before it names the sponsor; the match stores a single X or LinkedIn post's posted words, and looks while a post draft waits. Against the plan's words, a Reddit post goes only to a subreddit the listener has met, so a new Reddit account plans nothing until its first sweep, and says why. Tests went from 410 to 420. Smoke-tested on the local backend in mock mode: a week planned for an X account, 6 of 14 slots with the sponsor and none on a question or a one-liner; a Hacker News idea written as an Ask HN title with talking points; the post page with its place, its title, the talking points and what to do with them.
- Slice 9: done (bbb7851 each platform's numbers for what went out, and the account's karma or followers; e3cc2a6 the reach line, the funnel from reach and the Posted page; 4ad1648 Today on the studio's clock; d2bc6d2 the cleanup; bbcdc29 and cd0fe20 the review). The review found that Today asked again every minute and unmounted the drafts being edited while the answer loaded, that the post page read every snapshot of the account since the post went out, that every screen with a funnel read four weeks of snapshots it threw away, that a number nothing read showed as zero (LinkedIn's reach, a Hacker News comment's points, an account's comments), that the trend counted the whole reach of items posted before the window on its first day, that the mock read numbers the real readers cannot, and that a comment notification opened the Posted page without scrolling to its item. So: a post or reply keeps its last read with when and whether it was mock, and only the account report reads snapshots; a number not read is null and shows as a dash, with why; the trend counts only the window's items; Today moves its clock by the hour and keeps its last answer. Against the plan's words, the report counts posts and replies, and what the operator posted without a draft is listed on the Posted page but not measured. Tests went from 420 to 428. Smoke-tested on a reseeded backend in mock mode: a metrics pull on an X account read five items and its followers, and the account report, the workspace report, the Posted page and Today rendered; the Hacker News and Reddit paths are proven by the integration and reader tests, not in the browser, since the seed has X accounts only, and Hacker News's public API was read once to check the shapes the reader expects.
- Slice 10: done (2ec32cc the dimension catalog and the goal metric ladder; 0c47198 community weights, removals and the next steps; 108af06 every waiting draft makes room in the sponsor dial; 8ddb2e7 the cleanup; 0ba30c4 the review). The review found that a test could be decided on items still in their window, on clicks that came weeks after, or on a lucky early lead read every hour; that a reply test on Hacker News, where a comment shows no points, would never end; that a hook test could put every sponsored slot in one variant; that a post kind variant could be planned into a place that changed its kind; that a second decided post kind undid the first's swap; that ideas kept an ended experiment's variant; that community weights were reviewed on platforms whose planner never reads them, and scored on replies, which bring no clicks; that a removal took a community away for good, while the listener kept answering there; that "taking off" read every snapshot of the account for each reply; that an experiment was "near a decision" while its other variants were far short; and that three accounts with comments left the digest no next step. So: only measured items within their window count, a test is read once at its floor with a two-sided Welch t test and a minimum of events, and one with no clear winner stops; reply dimensions and post kinds are decided on reach; hook and call-to-action variants are balanced within the sponsored and the plain slots; a post read keeps the counts of the read before. Against the plan's words, a removal marks its community removed instead of zeroing its weight: the plan and the listener leave it out until the operator ticks off the checklist item, which takes it back; community weights are reviewed on Reddit only, over posts. Tests went from 428 to 443. Smoke-tested on the local backend in mock mode: Today lists the next steps, the experiments page's query lists the running reply test, and a second metrics pull on an X account stores the counts of the read before.
- Slice 11: done (09e6fa2 a sponsored post carries its link; 8004145 no clicks counted where a post links directly, and subreddits weighed by signups; 8619e75 probable conversions; d15cd8b `heard_about_us` and ADR 0003 amended; 64d9d02 the cleanup; f4ec95d, 5ba569d and e9ac16f the review). The review found that the workspace report read all accounts' signups as a share of only X's and LinkedIn's clicks; that the PostHog reader stopped at 1000 rows, oldest first, so a busy product's newest conversions were dropped without a word; that every account read its platform's probable conversions again, each read fetching every platform's; that where a link goes was inferred from the draft shape, and the writer's brief held the sponsor twice; and that the "what works" ranking and the pillar review broke ties on clicks a Reddit or Hacker News post never has. So: rates from clicks show only where every click is counted; the reader pages through every row and fails past 50,000; one `pull_probable` job reads the workspace's probable conversions a day; shared `SPONSOR_LINKS` names each platform's link kind and placement, and the brief carries `sponsor: { link }`; ties break on signups per post, and clicks per reach counts only counted clicks. Against the plan's words: the UTM keys stay ADR 0003's (the account's handle as `utm_source`, the platform as `utm_medium`, the post's slug as `utm_campaign`, its variant as `utm_content`) rather than `utm_source=reddit`, `utm_medium=community`; only a post that names the sponsor carries a link, and replies none, so reply tests stay on reach; a Reddit or Hacker News post's clicks show as not counted, a click test there is refused, and the Reddit community weights score signups per post; probable conversions are stored by platform, never an account, read once a day for the workspace. Tests went from 443 to 449. Smoke-tested on a reseeded backend in mock mode: the seeded sponsored X posts carry their `/go/` links, a click redirects with the account, platform and post in the UTM parameters, a written post kept no link when its slot carried no sponsor, the daily pull queued one `pull_probable` job, and the account and workspace reports show "Probably from X" apart from the funnel; the post page shows the link with Copy. The Reddit and Hacker News link paths are proven by the integration tests, since the seed has X accounts only.
- Slice 12: done (c4ea197 the form offers only what a dimension can be decided on; 719b343 each sponsored post its own mock conversions; b4d5f07 a platform's name with a one-letter typo; 071c676 half a Reddit sweep in the account's subreddits; 14ae74b and f259f3f the seed; 4f4720f, 089533e, bdb2385, 380aea1 and fad7607 the review). The review found that the one rule for what a dimension is decided on covered clicks but not reach, so the form still offered reach on a Hacker News reply test and on LinkedIn; that the metrics pull read the mock's visits in real mode for PostHog to throw away; that the platform names sat in two tables; that the sweep's two searches ran one after the other with the split rule in an action; and that the seed's tracked link skipped the platform's rule. So: core `measurableMetrics` says what a dimension can be decided on for the account, and the form reads it through a query; the visits are read only in mock mode; the long names are read with a typo, the short ones only as written; `mixSweep` is pure and tested in core; `sponsorLinkOf` returns a tracked link with its row or a direct one. The listener's sweep keeps half its threads to the account's subreddits weighted above zero and reads all of Reddit for the rest, so it still meets new communities.
- Slice 13: done (4955a4d; 07da7e8 and 8770b39 the review). Conversions are an account's by its handle as `utm_source` and its platform as `utm_medium` together, so a handle is taken only on its own platform, in any case; ADR 0003 records it. Smoke-tested: `ada_automates` on Hacker News was made beside the X account of that handle.
- Slice 14: done (e118536; fcc1d76, 902583a and 6768f27 the review). The review found that a post moved out of the day left its variant's turn uncounted, so one daily post at 22:00 never gave "later" an item and the test never ended; that a winner moved the hour even where the slots then slid back; that ideas kept the moved hour after a stop; that on a platform with no reader of the account's posts the window measured when the operator marked a post; that 90 minutes around variants two hours apart counted one post for either; that the review would test the losing hour again under another name; and that chat and a move kept a moved hour out of the test. So: a whole day moves by one variant, the variants taking the days in turn; a test starts only where every variant keeps every post in the day and the account's posts can be read, and the hours, the posts per day and the timezone stay put while it runs; a post counts only when the match found it within 45 minutes of its hour, and the page says apart how many went out off their hour and how many have no known hour; a stop or a decision puts the ideas back at their slot, moved by the winner; a decided posting time is not tested again within 180 days. Against the plan's words: a decided test moves the account's hour and keeps no default (CONTEXT.md, "Posting time"), and the variants are two hours either way, not three, since a day's posts are three hours apart. Smoke-tested on the local backend: a test on Max planned the week alternating 17:00 and 19:00, moving the hour was refused, and the stop put every idea back at 17:00.
- Slice 15: done (03699ff; 6768f27 the review). A posted post or reply keeps one `posted` field: said with no link, linked, or found by the match, each with the edit share where one was read; the indexes read `posted.at`. The review found no reader left on the old fields; it narrowed `postedItemOf` to the linked or found shape, moved the kept edit share into the match, took out the match time nothing read, and put `wentOutAt` where readers fell back to another time. The post page now names the account's platform in its link. Tests went from 449 to 466 over slices 12 to 15. The local backend was reset and reseeded for the schema change, and the post, replies, Posted and experiments pages render without console errors; a refusal listing three metrics came back worded by `Intl.ListFormat` on the Convex runtime.
- Slice 16: done (545c5f5 a forum account and the mock forum reader; b4a5ba2 the Discourse reader; c28d343 the match and the comments on a forum; d30df03 the review). A forum account is the operator's username on one forum, found at setup from any of its addresses: a public Discourse forum is read through its JSON with no key, a private one is refused, and any other software (the Zapier Community) is run by hand like LinkedIn. The account keeps its forum beside its platform, read as one place (shared `placeOf`), so links, handles and the utm_medium (the forum's host, ADR 0003 amended) are the forum's own. Categories are communities, placed, weighed and half-swept like subreddits. The review found that every sentence about one account still named a forum "Forum", that a pasted topic was drafted without its category's rules (its link names none), that the Discourse id scheme sat in core/match.ts and only one way round, that two queries listed the forums, that the reader read the categories and guidelines on every call and the guidelines outside the rate-limit wait, and that a tracked link's platform was no longer read. So: `PLATFORM_LABELS` names only one-site platforms and a sentence reads the place, the kind or the platform in words; a reader can say where a thread was said; shared `sameThread` reads a topic as one thread both ways; one forums query; one request path; the link column is gone. Against the plan's words: Discourse shows a visitor no mentions, so a forum hears none; a found topic's reach is its first post's likes, a posted item's how many read it. Tests went from 466 to 492. Read live once against the n8n Community (search, the account's posts, their numbers, its likes, the rules of Questions); the first try hit its rate limit, which is why the reader waits and retries once. Smoke-tested on a reseeded backend in mock mode: a forum account made through the setup (the address checked, a handle taken on that forum refused), Listen now drafting replies in categories, a pasted topic drafted under "Questions", the post page naming the forum, the Providers row, no console errors.
- Slice 17: done (5291c48 a Reddit or forum account's first plan once the listener meets a community; afb1806 the first checklist items and the first post's next step; f747da0 where keys go, a missing key by name, and the setup's hints; d25d982 Today's Plan this week in one request; c08e933 the setup's copy for Reddit and forums; 273853f the review). The operator asked whether a new user knows what to do; the read found the setup clear and the days after it thin. The review found that the plan a first community set off would have run while the sweep still read the others' rules, sending two weeks of posts to the first subreddit; that an account on a forum Stepradar cannot read was promised a plan that never comes; that a removal the operator looked at ended the wait without a plan; that Clear history left the voice item done; and that a missing Reddit key had its own sentence. The `learn_voice` item stays ticked off by hand, unlike the connect item, since an account with no posts of its own could never close it. Tests went from 492 to 497. Smoke-tested on the seed: a Reddit account added from the sidebar said why it planned nothing, and Listen now met r/n8n and planned its two weeks.
- Slice 18: done (759cdca standouts, round-ups and the writer; 078ccc6 the post model test; a9fff9f the weekly round-up; 55455be Today's proposal and the post page; e915699 the mock's comments; edb1a66 the module path; 01d6948 no thread that names the sponsor; e2a6d4a the review; 5190e7f a test that hung on the hour). The operator asked for posts that repeat what did well in the niche and for one post that answers similar questions together. A push of the backend found that Convex takes no hyphen in a module path, which convex-test does not check, and planning a week in the demo modeled a post on "Has anyone here tried Formstep?", which would have planted the question ground rule 5 forbids. The review found that a round-up's questions were held back even in weeks no post could hold one, so on Hacker News they aged out unused; that the standouts and the round-up took the reactive posts and dropped their signals; that once "modeled" won, the review counted every later post as modeled; that a replaced modeled post kept its variant; that the planner acted on keys a post model test did not have to carry; that a test with no standouts left would hold the account's one test for good; that questions found by the niche alone were filed under the first pillar; and that the prompt asked for the standout's kind of post and the post's intent at once. Tests went from 497 to 516; the seeded report's test had been failing every afternoon, as it counted a post at the edge of its window by the hour it ran. Smoke-tested on the seed: a post model test for Max planned three modeled posts of seven, and the post page shows the thread.
- Slice 19: done (11289f9 consistency, the leak and the growth line; ccfc680 the review). The review found that a click leak aimed the strategy review at a post kind test, which is decided on reach; that a post counted as due before its hour; that the growth line read each span through the report's whole funnel instead of its own rows, once; that clicks were counted by when they came instead of by the window of the post they came from; and that the Monday digest went out with every count at zero. Seen in the studio: Today's Last 7 days and the report's Posted as planned. The leak and the Monday digest are checked by tests only.
- Slices 20 and 21: done (cd6f366 the rising push and the bio link; 7d19ff2 reworked posts, open problems and launches; 752e2dd the review). The review found that a reworked post handed the writer the product's name and the tracked link of the post it came from; that a launch could sit beside the day's idea, go out on an account whose dial is 0, or twice on one day; that a launch whose community stopped allowing the product would be written without it; that the bio link kept the website as it was when the link was made; and that a rising thread found in the quiet hours was pushed at their end, when it no longer rose. The bio link is now its own kind of tracked link; the local backend's links were given their kind in place, without a reset. Seen in the studio: the launch form (an X account planned, a Reddit and a forum account left out with why) and a bio link made on the account page. The rising push and reworked posts are checked by tests only.
- Slice 22: done (16fa38d the judge; ce08d8d and 665cbe5 the review). The review found that the job runner failed the post of every failed job but the judge's; it now fails a post only when its write fails. It also found that a draft with no reading yet (written before the judge, or whose reading failed or was dropped by an edit) had its first reading from the operator's edit, which sent the operator's words back; a judge job now says whose words it reads, and only the writer's are sent back. Checked by tests only: in mock mode the judge's reasons come from rules on the words (a question gives a reason to comment, a number or several parts one to like, a post that teaches, informs or shows one to follow).
- The studio's redesign (operator, 2026-10-23: "the UI is generally confusing… hard to see what belongs together"): done (ae1251f Today and the grouping vocabulary; e0796b7 one frame for every account page and the overview; 149c049 replies; 198b21a posted; ede3d9b the account's report; 0a9e946 strategy; 192ca9e memory; 9b15f28 voice; 00c6ea1 the post page; 000f290 the workspace report; 72940d0 experiments; ba4d084 signals; bd95aed agents; 0a95dd6 the checklist and the accounts; b16aedc providers; 9ffe234 setup and onboarding; 1b611ce the post editor on a phone; 752c360 the review: empty slots, one card band, one card table). Every page now sits on a canvas with what belongs together on one card: alerts first (what failed, what waits on the operator), the work in tabs or cards, the rest in collapsibles. An account's seven pages share one frame with tabs, and the Report moved into it. Tabs are links, kept in the address, and their panels stay mounted, so a half-edited draft survives a switch. Seen in the studio at 1440px: every page; at phone width (390px, in a frame): Today, the account overview, the post page and the reports. Not seen: the first run's setup (the local workspace exists), onboarding's later parts and Done, the real-mode alert, a failed post's alert and a weak judgment's alert, for want of local data.
- Slice 23: done. PostHog, conversions, probable conversions, the value per paying customer and the reworked post are out; the funnel, the ladder, the weights, the goal note, the growth line and the digest read clicks and reach (ADR 0003 amended). `posts.integration.test.ts` "plans post slots by the cadence" failed before the slice and still does.
- Slice 24: done. The operator's provider keys live in `providerKeys`, set from the setup's new key step and the Providers page's Your keys card; every action reads them once and hands them to the providers it builds (ADR 0005). The review of slices 23 and 24 found that a growth span dropped the change from the read before it, that the digest added karma, followers and likes into one number, that "what works" added reach across platforms and counted clicks against reach never read, and that the leak kept a one-step funnel; all fixed, the leak now one click flow (shared `clickLeak`). A key shorter than 12 characters is refused, and the setup's Add it later shows in mock mode only.
- Slice 25: done. A Discourse search reads the forum's newest topics without a term. Read live on 2026-11-15, a Sunday: in 12 hours the n8n Community started 3 topics, the Make Community 1, the Bubble Forum 1 and the Softr Community none; the classifier turned down all but the one already drafted (two were product spam, one a services ad, one a beginner's self-hosting question).
- Slice 26: done. Read live: the n8n account's poll stored 21 signals (20 from the four forums, 1 search suggestion, none from Hacker News) and named Reddit unread with its three keys.
- Slice 31: done. The five live accounts took a niche and a bio each, written by hand, and their bio items quote the new bios. Read live first: the Bubble Forum lists about three new topics a day and the Softr Community about one a week, so the listener, which looks 12 hours back, kept none there; n8n lists about thirty a day and Make nine.
- Slice 30: done. The live accounts took their platform's days through a one-off migration (every one two days a week); the n8n Community account's six ideas next week became two, on Tuesday and Thursday. The "plans post slots by the cadence" test had failed on Sundays since slice 23: it planned next week, whose Monday is due the next day, so it now plans two weeks out.
- Slice 29: done. Read live: a poll of the n8n account kept 18 threads on its niche and dismissed 48, a Make account's 26 and 40; the outage standout left Today. The 60 forum signals stored before were dismissed by hand, to be read again under their new names.
- Slice 28: done. Read live on the n8n account: three pasted threads drafted without a story or a staged opener; after the rules asked for what to do rather than what "I" do, the third came back in two imperative sentences.
- Slice 33: done. Read live: 107 forum signals sat under Cold and the page showed two search suggestions; after, 19 forum signals show, the freshest at 54. Re-read against the slice 31 niches, the classifier dismissed 47 of 107 new signals, and read twice it flipped on 2 to 7 threads per account (the n8n account's "How to send an OAuth2 access token in a custom HTTP header" among them), which the fit floor steadies. Sixteen other-forum signals still new on the forum accounts were dismissed by hand. A signal made into a post on the n8n account came back as one 2,000-character paragraph opening "This post gives"; rewritten under the new tells, it came back in seven short paragraphs ending on a question. Seen: the n8n account had 5 heard threads waiting, fit up to 0.8, while its budget had gone to older ones at 0.45 and 0.55. Tests went from 565 to 570.
- Slice 32: done. The live workspace took an empty profile through a one-off migration, since the backend holds the operator's own data and is never reset; saving a proposal is left to the operator. Read live: the proposal read formstep.io in five seconds; the first one named n8n and Zapier as competitors, which every thread of their forums names, so the prompt now keeps platforms the product plugs into out, and the second named Typeform, Tally, Jotform, Content Snare, FileInvite and Fillout with eight search terms. On Hacker News those fourteen terms found one story on the niche in a week ("Show HN: BootForm", by "Jotform"); the three-word terms found none and "Tally" and "Content Snare" matched loosely, as slice 26 found for short terms, which is why the profile's query has its own limit. Reddit could not be read (slice 27). The classifier half was measured on the four forums and taken out. With the competitors and five pain points in its prompt, the classifier kept fewer of each account's 11 to 36 kept forum threads, read twice each way: 19 and 18 without against 18 and 12 with on the n8n Community, 21 and 18 against 13 and 11 on the Bubble Forum; said inside the rule for `relevant` instead, still 2 to 4 fewer on every forum, where two reads without the profile differ on 2 to 7 threads. It brought back none of 160 threads dismissed that week. On five written posts (two naming FileInvite and Content Snare, two with a pain point the pitch does not say, one naming Tally in passing) the classifier without the profile read the first four as relevant on all five accounts and the fifth on none; the profile changed only whether the n8n account's two competitor posts were worth answering. Seen in the studio: the Providers page's profile fields filled by a proposal, before the pain points left. Not seen: the setup's new step, since the local workspace exists. Tests went from 550 to 565.
- Slice 27: done. Seen in the studio: the Reddit account's paste form with the rules field. The browser run it was built for did not happen: the studio's built-in browser does not open reddit.com.
- Slice 34: done (smoke test on the live workspace, 2026-11-16). Read live: the n8n, Make and Bubble forums hide the operator's profile from visitors, on n8n because the account is new there (trust level 0, seen on its post) and not because of a preference, so the match failed every ten minutes (109 times) with advice the operator could not follow, the metrics pull failed with it, and the topic the operator posted on the n8n Community on 2026-11-11 and the answer under it were never read. A hidden profile's posts are now read through the forum's search (`@handle`), each whole from its post, and its likes counted on them. A found topic was judged and answered from the search's first 150 characters; the ones a sweep keeps are now read whole (up to 6,000 characters), and the listener leaves out a topic closed or already solved. A failed job stores a refusal's own words without "Uncaught ConvexError" and the stack. After: the match, the history import (one post), the comment poll (one comment, three days old, so let go) and the metrics pull ran to done on n8n, Make and Bubble; the Softr account's handle does not exist on that forum, which its failed job now says in one line. Tests went from 322 to 324 in `packages/convex`.
- Slice 35: done (ADR 0006, the operator's change of direction on 2026-11-16: signals and replies first). No post is planned on its own: the Monday plan, a new account's first two weeks and the plan after a first community are gone, and Plan this week, Make a post, the chat and a taken suggestion are the only ways a post is made. A found thread is kept only at a fit of 0.6 or more. The writer reads the discussion a reply joins just before it writes (a reader's `discussion`: on a Discourse forum the topic's other posts, an accepted answer marked), chooses how to answer and how long, and writes at high effort; a judge then reads every reply (answers the question, adds something, stands up), sends a weak one back once and passes on a thread twice weak, and a draft that passes shows the judge's sentence beside it. Read live: the 10 drafts written from blurbs were heard again with their whole threads (3 loose fits passed on) and 10 drafts written under the new rules; they settle between earlier answers ("the $$123 escape suggested above won't help", with the regex that shows why) where the old ones guessed from 150 characters. Tests: 326 in `packages/convex` before the experiments left.
- Slice 36: done. Experiments are out of the behavior, the studio and the code (9 files deleted, about 6,200 lines), built by a subagent against a written brief and checked here: the weekly review keeps pillar and community weights, a post's hook and call to action are fixed house defaults (shared `WRITING_DEFAULTS`), the reply target and the sponsor mention are the old controls, and Today's steps lost the experiment steps and "fell behind". A one-off migration cleared the live workspace (4 experiments, 4 journal entries, the tags on 12 replies, the pointers on 4 goal notes and 4 strategies), and the schema dropped the table and the fields. Tests went to 180 (shared), 28 (studio) and 294 (convex).
- Slice 37: done (the operator, 2026-11-16). An account can be deleted, with everything kept of it, page by page, from its settings behind an inline confirm; the Softr Community and Bubble Forum accounts were deleted that way after the operator confirmed (the Softr handle did not exist on that forum). The product profile proposed from formstep.io was saved (6 competitors, 8 search terms). On a forum the profile's names are now searched as phrases, in topics and answers, three seconds apart, by the listener only, since two jobs searching at once met the forums' limit on a visitor's searches; a post found by a name is the post a reply answers and carries the name, the classifier is told the competitors and the search terms, and the writer may say what the sponsor does differently where the rules and the dial allow. Read live: Jotform, Typeform, Tally and Google Forms mentions found on the n8n and Make forums, replies among them. The Signals page lists a thread two accounts found once, and a thread or a comment there takes Draft a reply. Suggestions: on request the researcher, the analyst and the writer discuss one account's signals in turn and at most five suggestions are drawn, each on a stored signal (`suggestionRounds`). Read live on the n8n account in about 30 seconds: the researcher named the unanswered question under the operator's own post first, the analyst refused a promise of an example that does not exist, the writer passed on an opinion poll; the taken suggestion became a judged reply draft to that question. A thread the account passed on or let go stale is asked for again when the operator picks it, with the thread as it reads now; the fit floor holds when a reply is written as well as when it is heard; and a sweep's result says how many threads the classifier read and names the first ten it dropped, each with why. After a second re-read of the threads still stored with 150 characters, every draft waiting on the two forum accounts was written from its whole thread and judged. The hourly tick ran the sweep, the research and the match together with no forum limit met. Tests: 300 in `packages/convex`.
- Slice 38: done (ADR 0007, the operator, 2026-11-16: no more karma farming; be there when potential customers are). A found thread is relevant when its author or its readers have the problem the sponsor solves now, and it is kept only when its author asks, asks for a recommendation or complains (shared `BUYER_INTENTS`), at a fit of 0.6. The listener searches the sponsor's own name beside its profile, and a found thread that names it is kept by rule (shared `asksAboutSponsor`) and answered; the dial neither blocks nor counts that answer. The X follower floor is gone; every reader hands the listener the newest threads first instead of the busiest (`rankFound`), a sweep keeps its likeliest customers, and the replies page ranks drafts like Today. A forum topic stays fresh for three days. Read live after the push, twice: the n8n Community sweep read 7 and then 8 topics, the Make Community sweep 6 and then 5, and both kept none, each dropped with its reason ("no customer: Beginner asking NPX versus Docker for self-hosting n8n", "Agency hiring advert for Airtable and Make builds"). No thread naming Formstep was found in either. Tests went from 508 to 514. `$cleanup` and the maintainability review were not run on this slice.
- Slice 39: done (ADR 0007, point 6; the operator, 2026-11-16: someone stuck with a competitor is worth knowing about, to write to them about Formstep). The classifier reads on every found thread whether its author is stuck with one of the profile's competitors (`stuckWith`, refused when it names a product the profile does not), and the listener keeps each such thread once per account in a `switchers` table, whatever it made of the thread as a reply. Today has a fourth tab, Stuck with a competitor: the person, the competitor, what they are stuck on, their post, a link to their page (shared `profileLink`), Contacted and Let go. No message is drafted unasked (slice 40). An account's deletion takes its switchers with it. Read live after the push: the n8n Community sweep kept the Jotform Enterprise user slice 38 dropped ("Enterprise API domain rejected by the native JotForm node, forcing webhook and HTTP workarounds"), Today showed them with a link to community.n8n.io/u/semari, and the Make Community sweep found none.
- Slice 40: done (the operator, 2026-11-16: draft the message only when I ask). A switcher's card on Today has Draft a message: the writer drafts, on the operator's key, a message that opens with what they wrote, names the sponsor with the affiliation line, says how it could help with what they are stuck on, carries no link and no word against the competitor, at most 600 characters (shared `messageShapeProblems`, core `messageDisclosureProblems`), once more with the problems named, and refuses with them after a second miss. The message is kept on the switcher; the operator changes it, copies it and sends it themselves. Draft again replaces it. Read live: asked for the Jotform Enterprise user on the n8n Community, the writer drafted 520 characters in about 40 seconds: a workaround for the node first, then the affiliation line, what Formstep does, and that it fits only if they move intake off Jotform, with HIPAA to check.
- Today's design pass: done (the operator, 2026-11-16, after a design critique of Today scored it 24 of 40: the thread swamped the draft, what waits was not at the top, focus was invisible). A reply card clamps the thread to four lines with Show the whole thread, drops a title that only repeats the text, hides a reach of zero, and its textarea grows with the draft; the counter shows only where the limit can be met. Today's lead says what waits in one sentence, the checklist alert names the oldest item (core/today.ts), the next steps sit above the lists under 1280px and leave out the comments step, the rail folds the unread numbers into one line, and the journal card is called Journal. Skip and Let go wait six seconds for Undo; a card that leaves hands focus to its neighbour; edits are kept in the browser until they go out; a card says New since the last visit and when it was opened. Focus rings are ash (5:1), the placeholder ash (4.57:1), touch targets 40px with 16px field text, the tabs fade and scroll their current tab into view, and the shell has a skip link. DESIGN.md lost its experiments and its unused dark tokens.
- Slice 41: done (ADR 0008, the operator's review of 2026-11-17). A waiting draft goes stale at the later of a day after it was written and its thread's freshness (shared `staleAt`), so a forum topic keeps its draft for its three days. A switcher needs a quote of its author's words that the post holds (shared `quotedIn`); a quote the post does not hold leaves the thread without one instead of failing the pass. A found post that offers or seeks work, by its words or its community's name (shared `offersWork`), is dropped before the classifier. Skip on a found or pasted thread asks why (shared `SKIP_WHYS`); the classifier reads the account's last four posted replies and last four skipped as not a customer as examples to follow (core `classifierExamples`). A kept found thread at 0.85 or more that names the sponsor or a competitor or asks for a recommendation is pushed at once as a possible customer, one a sweep, waiting out the quiet hours (shared `buyerAsk`). On the live workspace, a one-off mutation, run and removed, let go the 10 found threads heard before ADR 0007 that the operator had not picked, and the Tally switcher (a job post) was let go. Tests went to 190 (shared), 31 (studio) and 312 (convex). `$cleanup` and the maintainability review were left for the end of slice 44, over the four slices.
- Slice 42: done (ADR 0008, decisions 1 to 4; built by a subagent, the studio by one of its own, without the `$cleanup` pass and the review). Out of the behavior, the studio and the code (112 files deleted; about 22,000 lines out and 1,300 in): posts and everything that planned, wrote, judged, launched or linked them, the tracked links and the bio link with the worker, which only served `/go/:slug` (the studio is now static assets on Cloudflare), reach and strategy (snapshots, reports, the growth line, the leak, consistency, what works, the weekly review, the journal), the researcher's signals with its hourly poll, the search suggestions, the morning sweep, the brief and the problem log, the agents' discussion, and the chat with its directives. The readers no longer read an item's numbers or the account's karma, followers or likes, so a removal is no longer read either: a reply has no `numbers`, `removedAt` or `measured` status (a posted reply is final), and a community no weight or `removedAt`. An account's `cadence` is a top-level `repliesPerDay`; `publishHour`, `sponsorRampPosts` and `strategy` are gone. Memory keeps only the operator's facts and rules, active or retired, on the account's Rules and facts page. The morning digest says only what waits (drafts, switchers, comments) and the next step; Today's next steps are the comments and a draft about to go stale. The judge is no job role any more: it reads each reply inside the writer's job. The seed builds the workspace, its three accounts, Ada's drafts, posted and skipped replies, her rules and facts, a comment with its drafted answer, a switcher on the forum, and a thread Max heard that the writer drafts on first run. On the live workspace, the final code was pushed with schema validation off, a one-off mutation (run and removed) deleted the rows of the dropped tables (10 posts, 360 signals, 4 account snapshots, 2 messages, 2 suggestion rounds), the 8 memories of removed kinds (briefs and goal notes; there were no directives, facts or rules to carry over) and 253 jobs of removed kinds, moved each account's replies per day to the top level and stripped the dropped fields from accounts, communities and checklist items; the push with validation back on then read every row. Deployed functions went from 178 to 104.
- Slice 43: done (ADR 0008, decision 5). A daily web search (`web_search`, 06:20 UTC, and Search the web on the replies page) asks Google through Serper, on the operator's key (`SERPER_API_KEY`), a few of the product profile's queries a day in turn (shared `webQueries`, `queriesOfDay`): the sponsor's name, each competitor with "alternative", "vs" and "switch from", each search term, within the account's place (`site:reddit.com`, a forum's host; shared `webSiteOf`), this week and as it ranks now. A thread found on a Discourse forum is read whole by its id (the reader's new `thread`, which leaves out a closed, archived or solved topic) and heard like any found thread, as origin `web`; a Reddit thread is kept from its title and snippet (core/found.ts) as the new status `found`, waits three days for the operator to paste it on Today's Found on the web tab or the replies page (a found card), and the paste moves it to heard. A web-found thread is worth answering however old (`REPLY_FRESH_MS.web` is null). Without the key the pass stops and the checklist asks once, ticked off when the key is set; without the Reddit app's keys the hourly Reddit listen says so instead of failing. Read live after the push: both forum passes skipped with "the Serper API key is not set" and one checklist item asked for it. The Serper adapter is tested against its documented request and sample responses only: no live key checked it. Tests went to 93 (shared), 170 (convex) and 16 (studio).
- Slice 44: done (ADR 0008, decision 6). Where buyers ask, a card on the account's page: Find asks the product profile's finder queries (shared `finderQueries`: the sponsor's name, each competitor with "alternative", each search term, at most ten) of the web search on Reddit and on the open web (`private/finder.find`), places each thread in its subreddit or on its forum's host (shared `buyerPlaceOf`; a page that is no thread is left out), reads its title and snippet with the classifier as a found thread, and lists the ten places where most customers asked, with three of their threads each and whether the account listens there. The web search then keeps this week's Reddit queries to the subreddits the account met, and looks everywhere for threads as they rank. Not tried live: the Serper key is not set, so a Find in real mode is refused with the key's name (checked in the studio). `$cleanup` and the maintainability review then ran over slices 41, 43 and 44: the push's likeliest customer is one helper (`likeliestBuyer`), the checklist's ask for a key lives in core/checklist.ts, a snippet is judged by one rule for the web search and the finder (shared `snippetVerdict`), both ask the engine through one parallel `askWeb` and read through one `readSnippets`, a found thread's three days are part of shared `staleAt`, and `ClassifierExample` is a shared type the classifier no longer imports from core. Slice 42's deletion had neither pass. Tests went to 97 (shared), 171 (convex) and 16 (studio).

- Slices 45 to 48: done (the operator's smoke test of 2026-11-17, built in this session). Read live after slice 45: two sweeps a minute apart read 5 and 10 threads, then 2 and 6, none twice; the second read the older topics past the first's limit of ten, so a busy forum's backlog drains over a few sweeps and then each reads only what is new. The n8n sweep kept the Jotform Enterprise thread it had dropped the day before (the classifier's read flips, slice 32). On the live workspace three one-off mutations, each run and removed: six bio and voice items closed; the pillars of three accounts, one reply's pillar and one post's example mark cleared before the fields left the schema; and the answer the operator pasted for the n8n comment let go on 2026-11-15 made that comment's again. Seen in the studio: Today's lead and its tabs at 375px, the Dropped tab, the Listening row, the job lists, the voice page without examples, the account page without pillars, the checklist ranked, and the Where buyers ask card on the accounts step (not run: no Serper key). Not seen: the setup's first run (the workspace exists) and Draft a reply on a dropped thread in the browser (an integration test drives it). What dropping the pillars does to the classifier is not measured: its brief no longer names them. `$cleanup` and the maintainability review ran once over the four slices: the word a count takes is one shared `plural` for the studio and the backend, the checklist's rank is typed by the action kinds, the account page's Listening row is a `PageRow` with a view, the last web search the page never showed left the query, and whether a found thread was read before is one rule (core `readBefore`) for the listener and the web search where it had been two. Deleting an account now deletes its dropped threads, and a forum topic counts as answered only by a reply that waits, went out, or that the operator turned down with why: a draft gone stale or passed on by the writer leaves the topic's later posts to be read. After the last push a sweep on both forums read nothing new and no job failed. Left as they are: a search query carries the account's niche for the mock readers only, as an activity query already did, and a job's result is read through a schema (core `jobOutcome`) since the table stores it untyped. Tests went to 96 (shared), 176 (convex) and 18 (studio).
- Slice 49: done (the glossary review of 2026-11-17, built in this session). The code and the screens say what CONTEXT.md says. A customer is a customer everywhere (`CustomerThread`, `likeliestCustomer`, `customerAsk`, `CUSTOMER_INTENTS`, the notification kind `customer`, "Where customers ask"). A reply whose thread waits for a paste is `unread`, on Today's tab and the replies page's view too (`UNREAD_WAIT_MS`, `UNREAD_SHOWN`); "found" keeps its wide sense (`foundByListener`, `FoundOrigin`, the match's `found`). A comment or a switcher is `let_go` (`private.comments.letGo`, `private.switchers.letGo`). The account's own items are `AccountItem` in the `accountItems` table (`importItems`, `parsePastedItems`). The setup's account step is `/setup/accounts` (`private.accountSetup`, shared `account-setup.ts`, `SETUP_ACCOUNTS_MAX`), and no screen says roster or onboarding. The Providers page no longer names Google's suggestions and the problem log, and the bible's hint and the writer's proposal no longer ask what it shows. The live workspace took the words through a one-off migration, deleted after it ran: one switcher from `dismissed` to `let_go`, and the one row of `accountPosts` moved to `accountItems`; no reply was `found` and no notification `buyer`.
- Slice 51a: done (ADR 0009, built with `$forge` in a worktree). Shared `requests.ts` holds what a request asks and what its answer must hold (`checkRequestAnswer`, a post with its `t3_` id and its text, read whole), the calls the extension makes (`EXTENSION_CALLS`), the protocol (`EXTENSION_PROTOCOL`) and how a typed subreddit is read (`subredditName`). Core `requests.ts` asks once per subreddit while a request is open, hands the oldest out first and takes a claim back after ten minutes, and takes an answer or a failure only from a claimed request. The studio's `private.extension.createToken` makes a token in an action and keeps its SHA-256 (`extension` table); `/extension/claim`, `/answer` and `/fail` answer 401 to another token, 426 to another protocol, 400 naming the field and 409 with a refusal's words. An account lists up to ten subreddits (`listensIn`, `private.accounts.setListensIn`); core `startSweep` starts the cron's and Listen now's sweeps alike, asking the extension on Reddit in real mode and searching with the reader elsewhere, and in mock mode on Reddit too. An answer queues a listen job carrying the request, which `internal/listening.ts` hears through `judgeAndStore`, with the subreddit's rules from the answer. Deleting an account deletes its requests. Tests went to 100 (shared), 190 (convex) and 18 (studio). Codegen in a worktree pushes to the deployment it points at, so the worktree ran on its own local deployment.
- Slice 51b: done (built with `$forge` in a worktree). `apps/extension` is a Manifest V3 extension built with Vite into `dist/`, loaded unpacked. Every minute it claims requests; for each it opens old.reddit in a tab of a minimized window of its own, reads the listing, opens each new post it does not know (3 to 5 s apart) and reads the rules when asked, then answers or fails with what Reddit showed (`sweep.ts`). The page reader (`page.ts`) runs inside Reddit's tab, so it is one self-contained function; it is tested with happy-dom on three saved pages, with the operator's name, subscriptions, scripts and stylesheets taken out. The options page keeps the backend's address (default `http://127.0.0.1:3221`) and the token, and says how the last sweep went. The studio has a Subreddits card on a Reddit account's page and an Extension card on the Providers page (`private.extension.status`: when the token was made, when the extension last asked for work, and the deployment's `CONVEX_SITE_URL`). Seen in the studio against a seeded worktree deployment: a bad subreddit refused with why, a save normalized to `r/n8n, r/nocode`, a token made and shown once. Not run: the extension against Reddit, which only the operator's Chrome can do. Left for slice 53: the Reddit account's "Connect your Reddit account" item and the Reddit app keys on the Providers page still speak of the API.
- Slice 52: done (built with `$forge` in a worktree). A request is a `read_subreddit` or a `read_thread` (shared `RequestAsk`, `AnswerBody`); core `askExtension` asks once per subreddit or per thread while one is open, and `readsThroughExtension` says which accounts read through it. Core `storeFound` asks the extension to read each Reddit thread it keeps from a snippet in real mode, with the rules when they are not fresh; `internal/listening.ts` `hear` reads the rules from the answer, has the classifier read the whole text for a switcher, and moves the reply from unread to heard with the reply event `read` (core `hearRead`, shared `REPLY_EVENTS`), which queues the writer. The classifier's read of the whole text does not drop the thread: its snippet kept it, as a paste is kept. The extension reads the thread on old.reddit whatever host the link names (`readThread`). On Reddit the web search's week queries keep to the listed subreddits and the met ones. Left: a customer notification for such a thread still says it waits for a paste.
- Slice 53: done (built with `$forge` in a worktree). The gate first: the local backend answers any page in the operator's browser over its WebSocket, and a page on another site could have edited a draft and posted it from their Reddit account. So Submit needs the studio key (core/posting.ts): the first studio to open claims it (`private.posting.claimStudioKey`, run from the root route), keeps it in its browser storage, and the backend keeps only its hash in the `studio` table; `npx convex run internal/posting:resetStudioKey` frees it for another browser. `private.posting.submit` holds the edited text to `replyProblems` and the disclosure rules (the dial left to the operator), refuses a third post in a community within a day (`POSTS_PER_COMMUNITY_PER_DAY`), a reply already being posted and a non-Reddit or mock account, and asks the extension `post_reply`. The extension opens the thread on old.reddit, posts with the page's own comment form unless the operator's same words are there already, waits for the comment to show or for Reddit's error under the box, and answers with its link, id and text (`postComment`, `findComment`, `postReply`); the answer marks the draft posted with that link (core `markPostedByExtension`), and `private.posting.states` says Posting…, the failure, or that Reddit shows other words than approved. The studio's reply card has Post to Reddit. Seen in the studio against a seeded worktree deployment in real mode: Post to Reddit claimed the key and showed Posting…, and a failure sent as the extension showed Reddit's words with the button back. Not run: a post on Reddit, which only the operator's Chrome can do. `DAY_MS` is one shared constant now. Left: comments under a reply posted this way are read only through Reddit's API connection, as before; any public mutation stays callable by a page on another site, which only Submit guards against.
- Slice 54: done (built with `$forge` in a worktree). `apps/mcp` is a stdio MCP server over Convex's HTTP client (`STEPRADAR_CONVEX_URL`, default the local backend), bundled by Vite into `apps/mcp/plugin/dist/server.mjs`; `apps/mcp/plugin` is the Claude Code plugin (its `.mcp.json` and the `today` skill), listed by the repository's `.claude-plugin/marketplace.json`. Its tools: `today` (shared `todayText` over core `todayView`, each line with its id), `accounts`, `reply`, `skip_reply`, `let_go_comment`, `let_go_switcher`, `paste_thread` and `listen_now`, each the studio's own public function; a refusal comes back in its own words. It never posts. Run against a seeded worktree deployment through a stdio client: the tools listed, Today read with ids, a bad id refused. Left: `dist` is not committed, so the plugin needs `pnpm --filter @stepradar/mcp build` before it is installed (slice 56); a bad id comes back as Convex's validator error, not in the studio's words.
- Slice 55: done (built with `$forge` in a worktree). A prefactor first: the eight calls to Anthropic's API became one model (`providers/llm/model.ts`, `Model.parse`: a purpose, the system prompt, the messages, the schema), each adapter naming its own Claude model. The session is a second transport (`providers/llm/session.ts`): an ask is stored in `modelRequests` with the JSON schema of its answer (`z.toJSONSchema`), the plugin's `model_wait` claims it and `model_answer` or `model_decline` answers, and the action that asked waits on the row, polling every 1.5 s for 8 minutes at most, and holds the answer to the same zod schema the key's answer is held to; no answer in time is a refusal that says to run `/stepradar:listen`, never the key. `chosenModel` reads the workspace's `languageModel` at each ask (absent is the Anthropic key), and the providers take the action's context to reach it. The plan said the listener, the writer and the voice would become steps that wait on an answer; one action that waits on the row does the same within an action's ten minutes, with no step split, so they stay one action each. The Providers page has a Language model card (`private.model.status`, `choose`). The plugin's `listen` skill loops on `model_wait`. Run against a worktree deployment in real mode with the session chosen: a pasted thread asked for its community's rules and its classification, a scripted client answered both through the built plugin server, a misfit answer was refused field by field, and the reply was heard. Left: a new workspace still starts on the Anthropic key (slice 56 sets the session for an install); the writer's asks wait for a session the operator may not run, and fail after 8 minutes.
- Slice 56: done (built with `$forge` in a worktree). `pnpm stepradar` (scripts/stepradar.ts) is the install: on its first run, with no `packages/convex/.env.local`, it makes a local Convex backend in the CLI's anonymous mode (`CONVEX_AGENT_MODE=anonymous`, `anonymous:anonymous-agent` on :3210/:3211), which needs no Convex account, and sets `PROVIDERS_MODE=real`; every run builds the extension and the plugin, runs `convex dev` and the studio (on `PORT`, 3300 by default), and prints what is left by hand: load the extension, add the plugin, run `/stepradar:listen`. A Docker install keeps its backend and is only run. Run as a new user (an empty `HOME`, no `.env.local`, studio on 3310): every step passed, the studio answered, the deployment was in real mode, and the plugin read Today through it. A new workspace starts on the Claude session (`private.workspace.create`); one made before keeps the Anthropic key. The protocol is one for every piece (`STEPRADAR_PROTOCOL`): the extension's routes answer 426 to another, the studio says so above every page (`private.workspace.protocol`), and the plugin refuses every tool until both match. No migration runs on start yet: every schema change since ADR 0009 is an optional field or a new table, which an older install takes as it is; the first change that needs one adds the runner. Left: the extension's default address is the Docker install's (:3221), so an anonymous install pastes :3211 from the Providers page; in real mode with the session chosen, the setup waits for `/stepradar:listen`.
- After slice 56: a review of slices 51 to 56 found what their gates could not, since none touched Reddit's rendering, a slow session or the installed plugin, and each is fixed with a test. Submit's comment is found by its id, not its words (Reddit renders a draft's markdown), and an earlier post is recognized by its words as rendered (shared `plainWords`); the reply keeps the approved words, and "differs" compares the words a reader sees. Submit refuses a reply to a comment, since the extension posts in the thread's own box. A post is claimed before any read, fails at claim when its draft no longer waits or it waited 30 minutes, and never goes out late. A model ask older than the session's wait is dropped at claim; on the session the writer drafts one reply a run (core `repliesPerWrite`). `pnpm stepradar` writes the backend's address into the plugin (`apps/mcp/plugin/stepradar.json`, read by the server, which refuses without it) and builds the extension with its routes' address. Run again as a new user: the plugin's file named :3210, the extension's default :3211, and the plugin read Today with no environment set. ADR 0009 has an amendment for what changed while it was built. Slices 52 to 56 were built with `$forge` but without a separate `$cleanup` pass and maintainability review each; this review stood for them. Not run by anyone yet: a sweep, a thread read and a post against Reddit itself in the operator's Chrome, the minimized reading window, and a full writer run answered by a real Claude session.

- Slice 59: done (built in a worktree, without the `$cleanup` pass and the review). Every three hours (`read comments on Reddit`, `schedule.redditComments`) each active Reddit account that reads through the extension asks a `read_comments` request per thread where one of its comments went out in the last week, by Submit or marked posted with a link (core `askToReadComments`): the post's id, the subreddit, each of the operator's comments in it by id and link, and the subreddit's rules when they were not read this week. One ask per thread is open at a time; a comment of the operator's added to a thread with an open ask waits for the next. The extension opens each comment's own page on old.reddit in its reading window, reads every comment there with the one it answers (`readRedditPage` now lists a thread page's comments, nested ones by `.child .sitetable`, a deleted one left out), and answers with the replies right under the operator's comments. The answer is checked against the kind's schema and heard by a `poll_comments` job that carries its request (`comments.hear`): only a reply under a comment the ask named, and not the account's own, is stored, through the same store as a forum's comments, and drafted. `read_thread`, which nothing asked since ADR 0010, is no longer asked or answered; its validators stay so the rows asked before still fit, and one still waiting fails at claim. The protocol is 2, since an older extension cannot answer `read_comments`. A sweep's rules are kept from every `read_subreddit` answer that brings them, whatever the classifier keeps of its posts, after the pass so a closed session fails it with one wait (`keepRulesRead`), so Draft a reply on a dropped Reddit thread works once a sweep read its subreddit; `rulesFromSweeps` still refuses for a subreddit never swept. Left: not run against Reddit itself; a reply past what a comment's page shows ("load more comments", "continue this thread") is not read; a comment the operator answers by hand on Reddit stays waiting until they mark its draft posted, since nothing reads the account's own Reddit items; a retried `poll_comments` job loses its request, as a retried listen does.
- Slice 60: done (built in a worktree, without the `$cleanup` pass and the review). Today is the inbox (`private.inbox.view`, core `inboxView`): the blockers, computed from state and closing by themselves, then one list across accounts of the reply drafts, the comments (a comment's drafted answer shows with it, not on its own) and the switchers, the soonest stale first (shared `staleAt`; a comment with no draft goes stale when it is let go, two days after it was written; a switcher never), then the oldest; a status (the extension last seen, whether a session listens, the newest sweep that read something); and a count of both, which the sidebar, the tab's title, each account's row and an account's page read from the same query. The open item reads one item whole by its kind and id (`private.inbox.item`): a draft with whether Submit can post it (core `whyNoSubmit`, the same check Submit refuses with) and where its last Submit stands, a comment with its answer, a switcher with their page. The blockers: no session listening while asks wait, or since a job failed for want of one (a session is listening when its plugin asked for or answered an ask in the last two minutes, kept on a one-row `session` table that `model.claim`, `answer` and `decline` stamp at most every 30 seconds, or while it works on an ask it claimed within five); the extension never connected, or silent for 15 minutes, while an active account reads Reddit through it; and the latest finished job of a kind for an active account when it failed with a refusal (a new optional `jobs.refused`, set by the dispatcher), until later work of its kind is done. A job that failed because no session answered is the session's blocker, not its own. The studio's `/` is the inbox page: the header with the count and what goes stale today, the chips and the account select in the address, the list pane, the open item beside it from 1024px (stacked under it, with a way back), and a status strip with Listen now for every active account or the filtered one. After Contacted, I posted it, Post to Reddit, Skip or Let go the next item opens; Skip and Let go keep their six seconds of Undo in the page's status line. The checklist goes: nothing creates a checklist item any more, so its table, page, queries and shared helpers are deleted (a push without the table is accepted with its rows still there, checked on a worktree deployment; the live rows stay in an undeclared table until slice 58's one-off migration clears them), and so do the next steps, Today's tabs and lead, `core/waiting.ts` with the accounts' counts, the Accounts page (only the sidebar linked it) and the last-visit marks. The sidebar is Inbox, the accounts with their counts, Add account, and Settings (still `/providers`). The plugin's `today` tool and skill are `inbox`; `reply` reads the open item's query. The protocol is 3, since the plugin's queries changed. A Submit's state is now read from the reply's latest request only, on the replies page too. Left: an opened or copied draft keeps a week for its link, so it sorts down the list the moment it is copied (the open one stays open, and what followed it opens next); a job failed before this slice raises no blocker, having no `refused`; Post to Reddit and Retry were not pressed against a real extension; a thread's comment count is not kept on a reply, so the open item shows its reach instead; DESIGN.md's account page, reply card and setup parts still say Today.
- Slice 61: done (built in a worktree, without the `$cleanup` pass and the review). An account has one page at `/accounts/<id>`: the header (mark, handle in mono, its place, what waits in the inbox for it linking to the inbox filtered to it, Pause or Resume, and a menu with Delete account and its confirm), then Profile (niche, tone, affiliation line and replies a day, each saved on its own with Save and a "Saved" check until the next edit; `accounts.update` takes only the fields given, checked by shared `profileFieldProblem`, which the setup's `proposalProblems` now uses too), Where it listens (the subreddits with "Saved N subreddits", `setListensIn` returning how many it kept; each community's rules read, when and what they say of self-promotion, or not read yet, from core `listensWhere`; a forum's categories met; Listen now), Rules and facts in place, Posted in the last 14 days (`posted.forAccount`: each reply with its link and how many comments came under it; items posted without a draft are no longer listed), and Read, not kept, folded (`replies.dropped`, the last 7 days, with Draft a reply). The account frame and its tabs, the replies, posted and rules pages, `replies.list`, `replies.ask`, `jobs.recent`, the account's job list, budget and last-sweep summaries go; the tests read replies by status from the tables (`test/replies.ts`). Providers is Settings at `/settings`: the product saving with "Saved", Claude Code (whether a session listens, as the inbox reads it; the plugin's install commands and `/stepradar:listen`, each with Copy), and the Chrome extension (address and token with Copy). `private.providers.status` goes, with the sidebar's mode label and the setup's mock line: the studio says nothing of mock mode. `LISTEN_COMMAND` is shared. No schema change and no protocol change. Left: the install commands say `./`, since the studio does not know the folder Stepradar is in; the menu is a disclosure panel, not an arrow-key menu; DESIGN.md's Undo window and Setup's account step still say Today.

#### Left for later

- Slice 49: built without the `$cleanup` pass and the review, being renames only. Names kept: the voice's `PostLength`, `VoicedPost` and `CountedPost` (an item's length), `FoundOnWeb`, `storeFound` and `found-card.tsx` (an unread thread is one found on the web), and the sidebar's Roster components (the list of accounts). An old `/onboarding`, `?tab=found` or `?view=found` link no longer resolves; no stored notification held one. ADR 0007 still names `BUYER_INTENTS`, as written then. The writer's bible proposal no longer asks for what the account never says, and nothing proposes rules in its place.

- Slices 45 to 48: the web search and Find have still never run live (no Serper key), so a snippet's drop, a dropped Reddit thread's Draft a reply and the finder before accounts are proven by tests only. A thread held back by a community's unread rules is read again by design, but no test holds it. Today's "kept" counts the last day's replies whatever their age, so on the day of the slice it mixed in the drafts heard before ADR 0007. What dropping the pillars does to the classifier's reads on the live forums is not measured. The thread the operator pasted for the n8n comment carries the truncated title it was copied with as its first line.

- Slices 43 and 44: a Discourse topic's page is read once each by `thread`, `discussion` and `community`, with no cache between them. A Reddit thread found on the web has no author until it is pasted, so it holds no switcher; the classifier reads only its title and snippet. A forum post past a topic's first twenty is not read whole. Search the web and the daily pass can meet a forum's limit on searches if the listener runs at the same minute. Open bio checklist items made before slice 42 still say "the bio and its link".

- Slice 42: an account's example posts are still marked when the voice is learned and on the voice page, but no writer reads them now: only the post writer did. `accountCounts` stays, since the voice and Clear history read it. A checklist item's `set_provider_key` action stays, though nothing opens one until slice 43 says a missing search key on the checklist. A comment stored under a post the operator made from a removed post draft keeps its row and shows under that item on the Posted page only while the item is in the account's history.
- Slice 6: the comment poll reads `accountItems` for items posted without a draft; that is what their `url` and `community` are kept for. A reader's `activity` takes the niche, the pillars and the time only for the mock history; the readers, once they take an account, can carry them instead.
- Later: the code's post `intent` (ask, inform, share, teach, show) is the glossary's post kind, and its `kind` (text, thread) is the post's format; renaming them to the glossary takes a migration, and they do not map one to one (the glossary's story is not the code's share, and inform has no counterpart). The post writer and the reply writer share their retry (`internal/drafting.ts`), but each still builds the account, workspace, directives and memory fields of its brief. A post's kind follows from its length (a thread is always long), yet both are stored and checked against each other. `XCadence` holds every platform's cadence. A matched X thread keeps its drafted parts, since only its first part is the item. A Reddit or Hacker News post matched by its link keeps the parts the operator typed, not the platform's title and body.
- Slice 10: A ban is not read: only a removal of a post or a reply is, and Reddit's removal is read from its fields without a live removed item to check against; a comment its moderators removed may not look removed to the operator's own token at all. A community whose rules cannot be read keeps its threads out of the sweep, and the next sweep hears them again; nothing yet tells the operator besides the job's result. A dimension's description is one text for replies and posts alike. A sponsor mention test counts every reply, though a thread whose community forbids the sponsor gets the control either way, which dilutes the difference.
- Later: in mock mode an X or connected Reddit account hears a new mention every hour, so Today and the digest keep growing there. The Providers page builds Reddit's reader with a placeholder grant to say what a connected one reads. The platform is held twice while an account is set up, in `AccountIdentity` and in its `PlatformFormat`. `HeardComment` and the reader's `HeardMention` are two narrowings of a heard thread, a notification's claim is an optional `claimedAt` beside its status rather than part of a union, and Reddit's comment reader reads the inbox whatever items it is asked about. A link the operator gives is matched only when the reader lists its item within the match's two days and newest hundred; a reader that reads one item by id would match the rest. A pasted LinkedIn link to a comment answers the post it is under.
- Later (from slice 9): a posted reply's or post's text means the draft before it went out and the posted words after. Only posts and replies are measured: what the operator posted without a draft is listed on the Posted page but has no numbers, which would take numbers on `accountPosts` items. A comment under an item older than the Posted page's week (an answer in a Reddit inbox) opens the page at an item it does not list. LinkedIn's followers are not typed in, so a LinkedIn account has no reach line. The studio derives a reply row's type from the replies page's query and a post card's from the week's, though Today feeds both from its own: the backend exports only its generated API. `XCadence` holds every platform's cadence.
- Slice 11: The PostHog queries for probable conversions and the paging are unproven against a live project. A `heard_about_us` answer is read by its words: a long platform name one letter off still counts, a platform it names in other words does not. On Reddit and Hacker News the visits a direct link brings (PostHog page views with the post's `utm_campaign`) could stand in for the clicks no one counts. The writer's `sponsorLink` mutation reads the post and the account again on purpose: a mutation reads its own rows, so the link is made from what is stored.
- Slices 12 to 15: the mock analytics' contract carries `mockVisits`, which only the mock reads, like a reader's `activity` taking the niche for the mock history. A posting time test cannot run in real mode on X and LinkedIn, where nothing reads the account's own posts, and a draft (not an idea) under a test keeps its moved hour when the test ends. A handle is compared without case on every platform, Hacker News included, though Hacker News reads a username as spelled. The mock comment poll answers every comment under every posted item, so on the seed's account Today fills with comment drafts past its reply budget within minutes. The researcher's poll still searches everywhere, as niche research should.
- Slice 16: a forum on other software hears nothing, and a topic pasted from it has no category, so its rules are never read; the `site:` web search through the suggestions provider, the operator's first option for the Zapier Community, is not built. A forum's mentions are not heard. A Discourse forum installed under a path (example.com/forum) is read as other software, and a topic slug of digits only would misread a link. The guidelines are read from the page Discourse serves without JavaScript, so a forum that changes that template leaves them unread. Every match reads a cut-short excerpt whole, post by post, within its window. The mock forum lists X-shaped history items, so mock mode never meets Discourse ids; the tests do. An answer to "where did you hear about us" that names a forum by its name ("the n8n community") is no probable conversion; only "forum" is read. An account keeps its forum as an optional column beside its platform, read through `placeOf`, as a notification keeps `claimedAt`; the writer's briefs carry the place's name beside the platform; the Hacker News and Discourse readers each decode HTML entities.
- Slice 17: an account with replies off never listens, so on Reddit or a Discourse forum its plan waits until a pasted thread meets a community. The bio item quotes the bio as the account was made; a bio changed in settings later is not followed. The profile edit links are each platform's settings page as of 2026-10, LinkedIn's the profile itself. The account settings' sponsor dial keeps its bare "0 to 1" hint. In a workspace with many comments waiting, a new account's first post falls below the three next steps Today shows. The `noMetCommunity` sentence names removals even to an account that has met nothing yet.
- Slice 18: on X a thread's reach is its author's followers, so a big author's quiet post can stand out; nothing reads X for real yet. A source with fewer than three threads found has no standout, so in mock mode only Hacker News has one. A round-up goes where the planner places any post of the account, not where its questions were asked. A post model test needs 15 measured modeled posts, one per evergreen post with a standout left, so it runs long on an account with few. The review still meets the post model dimension last; only Today proposes it. A replaced modeled post leaving its test has no test of its own.
- Slices 19 to 21: on Reddit and Hacker News, where posts link to the sponsor directly, no clicks are counted, so the click step never leaks there and the bio link's visits are not counted. The leak reads an account against its own 28 days before, so a new account has none until it has a window behind it. A rising thread found in the quiet hours is never pushed; it waits on the replies page. A reworked post comes only from another platform's account, never on Hacker News, and its source keeps a sentence that names the product in other words. Planning a launch again for the same day adds the accounts made since and leaves out the ones that hold it.
- Slice 22: replies are not judged. The judge reads the post's words, its place and its audience, not the community's rules or the account's numbers. A post the operator asks to rewrite after its first judgment is never sent back again, only judged.
- The redesign: an account's settings card ends with its buttons in the form, not on an action band; the seven account tabs scroll sideways on a phone with no sign that more follow; the replies, strategy, memory, voice, experiments and providers pages were checked at phone width only through the shared one-column grids, not in a browser.
- Slice 23: where nothing reads an account's numbers and its posts link directly (an unconnected Reddit account, LinkedIn), no experiment can be decided on it: signups were the rung that reached it. A community weight has nothing to break a tie on reach. The growth line's karma or followers gained needs two reads in a span, so a new account shows none in its first week.
- Slice 24: the onboarding does not ask for the Reddit app's keys when a Reddit account is added: connecting it is refused by the missing key's name, which points to the Providers page. With no sign-in, anyone who reaches the backend can replace or remove a key. Switching to real mode is still one `convex env set PROVIDERS_MODE real`.
- Slice 25: the researcher's poll reads a forum the same way, so a forum's signals are its five topics of the week that move most, with no pillar: a standout from a forum is filed under the first pillar, and a forum's questions never make a round-up. One search page holds 50 topics, which a busy forum may start within a week. A sweep's result counts what it kept and skipped, not what the classifier dropped, so `kept: 0, skipped: 0` reads like an empty search though the forum was read. Reddit and Hacker News still search each pillar as a phrase.
- Slice 26: a poll's `unread` shows only in the job's result; nothing on Today or the Providers page says research skips Reddit. Whether short search terms beat the pillars on Reddit is to be measured once the keys are set.
- Slice 32: on a Discourse forum the profile does nothing yet: its reader ignores the terms, and the classifier does not read the profile. The writer's briefs do not carry it either: a competitor's name there invites a comparison the account cannot back (ground rule 2). The search suggestions still ask about the account's own terms only. On Reddit a sweep asks once per term in the account's subreddits and once everywhere, so a full profile adds up to 28 requests an hour per account; whether that fits Reddit's limits, and whether the terms find more than the pillars, is to be measured once the keys are set. In mock mode the classifier drops a thread the profile found unless it shares a word with the niche, where the real one keeps it. The classifier's read of one forum thread changes between two runs on 2 to 7 of about 30, which no test holds still. The website is fetched by the backend from an address the operator types, with no sign-in in front of it (slice 24): it reads any address the backend can reach. Nothing on Today says the profile is empty; a checklist item is an account's, and the profile is the workspace's.
- Slice 29: (answered by slice 34: a hidden profile is read through the search.) A forum account plans one post a day at the least (`CADENCE_POSTS_MIN`), which is a lot for a product's forum. Checklist items made before slice 28's naming keep their stored titles.
- Slice 28: the chat's answers and the account proposals are not held to the writing rules. The rules' word list and the check's are not one list: the check keeps only words that are tells wherever they appear. Bios still say what the operator does ("I fix the n8n intake workflows that break at 2am"); the writer does not read them.
- Slice 27: rules pasted for a community whose rules were read within the week are not read again, like a sweep's.
- Slice 34: 10 of the 13 drafts waiting when it landed answer a question's first 150 characters (the 3 pasted ones had the whole text) and wait until they go stale. The writer still does not read the answers a thread already has. A comment under the account's own topic is let go after 48 hours, which is short for a forum where a topic gets an answer in days. The search asks a forum for its posts by handle at most 90 at a time for the match and 200 for the likes. A forum account whose handle does not exist there (Softr) is only told so by a failed job on the Providers page. A paused account still drafts replies to what is pasted; only its posts stop.
- Slices 35 to 37: a judge is a model reading a model and checks no fact against a product's documentation. Only the Discourse reader reads a discussion and a thread's whole text, so on Reddit and Hacker News the writer is told it was not shown the answers, and Draft a reply on their signals asks for a paste. The names are searched on a forum once an hour per account, 14 searches three seconds apart; a third job searching the same forum at that moment can still meet its limit. A name such as "Google Forms" finds threads that only use it, which the classifier's fit has to sort. A comment under the account's own item is still let go after 48 hours unless the operator takes it from the Signals page. A discussion reads one account; nothing discusses the workspace as a whole. Heard threads stored before slice 34 keep their 150 characters. Six ideas planned before slice 35 are still written the day before they are due unless the operator skips them. The `$cleanup` pass and the maintainability review have not been run on these slices.
- Slice 38: a Jotform Enterprise user stuck on a workaround in the n8n node was read as relevant but not worth an answer, since they asked for a fix and not for a tool; whether such a thread is a lead is the operator's call, read on the next weeks of drops. The sponsor dial and its ramp, the post planner, the weekly strategy review, and the karma or followers line in the report, the digest and Today's overview are still built for reach (ADR 0007, consequences). The signals' classifier floor (`RESEARCH_FIT_MIN`, 0.4) was measured against the old niche read and is not measured against this one yet.
- Today's design pass: the card keeps the thread above the draft (its reading order), clamped, rather than leading with the draft. Next steps that differ only by forum ("No draft of @onurhkb's has gone out yet" on two forums) stay two steps, since each links its own account. Nothing says what I posted it does when no link is pasted. The phone keeps the 56px rail. The undo window, the focus hand-off and the kept edits have no tests: the studio's tests run without a DOM.

## Risks worth knowing

- **Community rules and moderation.** Subreddits set their own self-promotion rules. Hacker News's guidelines discourage using the site mainly for promotion. The disclosure guard, the sponsor dial and community weights reduce the risk; they don't remove it. A removed comment is a signal to listen to.
- **Generated text.** HN and many subreddits dislike machine-written text. Draft shapes and the edit share exist for this. The operator's own words are the product there.
- **API access and cost.** Reddit's free tier and its terms for commercial use, X's prices, and LinkedIn's partner-only read access are all checked when the keys are set up, not assumed here.
- **Dark attribution.** Most readers on Reddit and HN search for the product rather than click a link. UTM counts undercount more than they did on video. Probable conversions are reported as probable.
- **Reddit fuzzes scores.** Read them as a trend, never as an exact count.
- **Web push on iPhone** works only from a studio added to the Home Screen. A browser that blocks notifications gets none. Today's in-app list is the backstop, so nothing depends on a push arriving.
- **Tokens in the database.** Reddit refresh tokens live in Convex, read only by internal functions. That is fine for one operator. A multi-tenant Stepradar would encrypt them.
