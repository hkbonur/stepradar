---
name: Stepradar
description: Calm, light-first product chrome for Stepradar, the sibling of Formstep's design system. One Inter family, tinted neutrals, one quiet green for "working", and a fixed set of status tints for drafts, replies and comments.
colors:
  paper: '#ffffff'
  paper-tint: '#fafafa'
  paper-warm: '#f5f5f5'
  canvas: '#f7f7f6'
  mist: '#e5e5e5'
  fog: '#d4d4d4'
  smoke: '#a3a3a3'
  ash: '#737373'
  graphite: '#404040'
  ink: '#262626'
  ink-deep: '#0a0a0a'
  hairline: '#0000000a'
  hairline-strong: '#00000014'
  field-green: '#10b981'
  field-green-deep: '#047857'
  field-green-soft: '#ecfdf5'
  signal-red: '#ef4444'
  signal-red-deep: '#b91c1c'
  alert-amber: '#f59e0b'
  alert-amber-deep: '#b45309'
  note-blue: '#3b82f6'
  note-blue-deep: '#1d4ed8'
typography:
  display:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '1.5rem'
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: '-0.02em'
  title:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '0.9375rem'
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: '-0.005em'
  body:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 'normal'
  label:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '0.6875rem'
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: '0.18em'
  mono:
    fontFamily: 'JetBrains Mono Variable, JetBrains Mono, ui-monospace, monospace'
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.6
    letterSpacing: 'normal'
rounded:
  sm: '0.375rem'
  md: '0.5rem'
  lg: '0.625rem'
  xl: '0.75rem'
  2xl: '1rem'
  pill: '9999px'
spacing:
  unit: '0.24rem'
  xs: '0.25rem'
  sm: '0.5rem'
  md: '1rem'
  lg: '1.5rem'
  xl: '2.5rem'
---

# Design System: Stepradar

## 1. Overview

**Creative North Star: "The Quiet Control Room"**

Stepradar is a product surface the operator opens several times a day, often on a phone, to answer three questions: who answered me, which thread is worth answering now, and who is stuck with a competitor. The chrome stays out of the way; the inbox carries the page. It inherits Formstep's tokens (paper, ink, one green) so the two products read as siblings, and adds a **status tint scale** for drafts, replies and comments, because the inbox is a list of things in different states and their state must be legible at a glance.

**Grouping is the layout.** What belongs together sits on one card, paper over the canvas, so the operator never has to work out which line goes with which. A page is a few cards, never a wall of rules: alerts first (what failed, what waits on the operator), then the work in tabs or cards, then what is secondary in collapsibles.

Rejected: dashboard grids of a dozen equal widgets, colored KPI tiles, "AI sparkle" iconography, chat bubbles styled like a consumer messenger, feed readers that copy a platform's look, cards inside cards. Reference point: Linear's inbox.

**Key characteristics**

- One Inter family. JetBrains Mono for counts, timestamps, handles, and job lines.
- Tinted neutrals. `#000` and `#fff` never appear as tokens.
- One saturated color in the chrome: Field Green means "working" (an account listening, a reply posted). Red means failed or blocked, amber means waiting on the operator, blue means informational. Never more than one role per element.
- An account is its platform's logo and its handle, never an avatar or an identity color. The logo is monochrome graphite, so it never competes with a status.
- Hierarchy by weight and opacity, not by grey text colors (One Ink Rule).
- Flat by default: a card has a mist hairline and a 1px shadow at 4% ink, nothing more; deeper shadows only on popovers and dialogs.
- Density: product-compact. 32px controls, 14px body, 12-column grid, 16px gutters at phone width.

## 2. Colors

Same palette as Formstep (see frontmatter). Rules that matter here:

**Status tint scale.** Each status of a reply or a comment has one tint, applied as a 6% background wash and a 100% dot on cards and as a pill in lists. Never a side stripe. Tints are the semantic colors, never new hues:

| Status            | Tint        | Reads as                           |
| ----------------- | ----------- | ---------------------------------- |
| heard             | fog         | not yet written                    |
| draft             | alert-amber | waiting on you: post it or skip it |
| posted            | field-green | out, you posted it                 |
| skipped           | fog         | passed on                          |
| comment new       | alert-amber | someone answered you               |
| comment seen      | note-blue   | read, not answered yet             |
| comment answered  | field-green | you answered                       |
| comment dismissed | fog         | let go                             |

**Light only.** The studio has one theme, light, read in daylight on a laptop or a phone (`color-scheme: light`); there are no dark tokens until a dark theme is designed whole.

**Surfaces.** Three layers: the canvas (`canvas`, one step under paper) behind every page, paper for cards, paper-tint for the sidebar and for a card's action band. Status tints never fill a surface; they tint a pill or an alert.

**One saturated voice per screen.** The inbox shows its tints because they are content. The chrome around it (nav, buttons, headers) stays ink on paper.

**Character counter.** A reply draft counts toward its platform's limit as the operator types, the way the platform counts it (X counts every link as 23). Under 90 percent of the limit the count is ash; from 90 percent up to the limit itself it turns alert-amber-deep, a warning the operator acts on; past the limit it turns signal-red-deep, because the platform refuses the reply and the studio will not save it. The count is 11px mono (0.6875rem), smaller than the Mono role so it sits beside the 12px draft label; the deep shades keep those small numbers legible on paper. Amber and red keep their meaning here (look at this, blocked); they never wash a background or mark a status. Color is not the only signal: the field names its counter as its description, and the counter is a polite live region that says "near the limit" or "over the limit" in words. The product pitch counts by the same rule against its 200.

## 3. Typography

- **Page title** Inter 600, 1.5rem, tracking -0.02em. One per page.
- **Card title** Inter 600, 0.9375rem (`text-title`), with its count as a mono chip beside it.
- **Meta** Inter 400, 0.75rem, ash: one line under a title, the hint under a field, the line under a list.
- **Body** Inter 400, 0.875rem, line-height 1.5.
- **Eyebrow** Inter 600, 0.6875rem, uppercase, tracking 0.18em. Reserved for the sidebar's Accounts label and the setup's welcome; a section is a card with a card title, not an eyebrow.
- **Mono** JetBrains Mono 0.8125rem: handles (`@automation.ada`), slugs, timestamps, counts in tables, job payloads.

## 4. Layout

- Left sidebar, 232px, paper-tint, collapsible to a 56px rail. Below 768px it is always the rail, so a phone keeps its width for the page; the mark button opens the full sidebar over the page with a 20% ink scrim, and following a link, tapping the scrim or Escape closes it. The wide preference is kept apart from it. Sticky at the top of the window while the page scrolls. At the top **Inbox** (Phosphor Tray, fill when active) with an amber count of what waits (the inbox's count: its blockers and items); the rail shows the icon alone, the count an amber dot. Under it an Accounts section: the eyebrow, then one row per account, oldest first (28px account mark, its handle as the platform writes it, a forum's name under it, its name and platform in the tooltip, at the right an amber count of the inbox's items for it), then **Add account** (a + and the words) to the setup's account step. The row of the account the page belongs to gets a paper-warm wash. Only the roster scrolls. At the bottom **Settings** (GearSix) to `/settings`; the rail keeps the icon alone. On the rail the account marks stack with a 36px hit area and the count becomes a dot on the account mark's corner.
- Content column with 24px padding, max 1280px.
- **Inbox** (`/`, the home page; CONTEXT.md, Inbox): edge to edge, outside the content column. A header on paper: "Inbox" at page title size with one ash line, "5 wait on you · 1 goes stale today" (or "Nothing waits on you"); at the right the filter chips, All, Replies, Comments, Switchers, each with its count (28px, fully rounded; the current one ink on ink, the rest fog-bordered on paper), and an Account select, both kept in the address (`?kind=`, `?account=`). Under it a polite status line that says what the last action did, with Undo while a skip or a let-go waits its six seconds. From 1024px two panes, each scrolling on its own: the **list** (23rem, 27rem from 1280px, paper, a mist rule at its right) and the **open item** (`?item=`, the first item by default, at most 52rem). The list starts with the **blockers** (CONTEXT.md, Blocker), each an alert, warning amber, a failed job danger red, its action under its words: the command in mono with Copy ("Copied" once copied), Open Settings, or Retry. Then each item as a row between mist rules: an 12px ash line with the kind at weight 600 in graphite, the place and the account's handle, and at the right its age ("4 h") or, within six hours of going stale, "stale in 3 h" in alert-amber-deep weight 500 ("Posting…" or a red "Post failed" while Submit works); the title at weight 500 on two lines at most (a comment's words in quotes); and one 13px ash line (the judge's sentence, a switcher's quote, where a comment's answer stands). The open row has a paper-warm wash, never a stripe. The open item: a 12px ash line (the place, who asked, when, the reach) ending in "Open on Reddit" (or the forum) with an arrow, which stamps the draft opened; the title at 19px weight 600; "The judge:" at weight 600 and its sentence in 13px graphite. Then the draft: "Your reply, as u/x" at 13px weight 500 with "Rewrite it in your words if you like" in ash at the right (the counter there near the limit), the textarea on paper with a fog border, growing to 60% of the window; its problems; then Post to Reddit (primary) where Submit can post it, else the link field and I posted it (primary); Copy (outline, "Copied"); Skip… (ghost), which asks why in place; and one 12px ash line ("Posts exactly this text from u/x." or "Post it yourself on <place>, then say so here."). Under it the thread folded in a `details` card. A comment shows "u/x answered you", the comment on paper-warm, then its drafted answer with Let it go for Skip, or why no answer is coming and Let it go. A switcher shows "Name @handle is stuck with <competitor>", "Stuck on:" and the quote, the post on paper-warm, the drafted message once asked, then Contacted (primary), Open their profile, Draft a message (or Draft again) and Let go (ghost). After Contacted, I posted it, Post to Reddit, Skip or Let go, the next item in the list opens and its title takes focus. Under 1024px the panes stack: the list alone, and an item opened from it takes the page with "Everything that waits" to go back. At the bottom a paper-tint **status strip**: a dot and words for the Chrome extension (green seen in 15 minutes, amber not seen or not connected while a Reddit account needs it, fog otherwise) and Claude Code (green listening, amber not listening in real mode, fog in mock), the last sweep ("Last sweep Nov 24, 12:04 · u/x · read 25 threads, kept 1"), and Listen now (ghost) at the right, for every active account or the one filtered to, with what each refused. With nothing waiting, one dashed empty state replaces the panes. The tab's title is "Inbox (5) · Stepradar".
- Setup (`/setup`): the first run, before any workspace exists. Every route sends there until the product is set up, and the page shows without the sidebar: a 40rem column on the canvas under the Stepradar mark, since every other page needs the product; each step's question and fields sit on one card. **Welcome**: "Welcome to Stepradar" at page title size, one 16px graphite paragraph on what Stepradar does, the four steps under an eyebrow as numbered rows between mist rules (each its name at weight 500 and one ash line), Get started (primary), and one 12px ash line that nothing goes out unless the operator posts it (and, in mock mode, that threads and drafts are made up until `PROVIDERS_MODE=real` is set on the Convex deployment). Then the steps, with a numbered step line above each (the current one in ink, marked as the current step): **Your product**, the question as the page title ("What do your accounts promote?") with a graphite lead, then the product fields (Components) and Next (primary); **Your Anthropic key**, the question ("Which Anthropic key do your accounts write with?") with a lead saying the writer, the judge and the classifier run on it and it is never shown again, a password field with the key's hint, once stored "Set, ends in …9f2a, 2 minutes ago" in 12px field-green-deep, in mock mode a 12px ash line that nothing calls Claude until `PROVIDERS_MODE=real`, then Next (primary, busy while the key is stored), Add it later (ghost, only in mock mode while no key is stored) and Back (ghost); **What to search for**, the profile fields (Components) under their question, then Save and build your accounts (primary, busy while it saves) and Back (ghost); saving hands over to the account step, which keeps the setup's layout and its step line as step 4 (`?first=true`) until the roster is built. A step names its problems (the backend's own words, a polite live list in 12px signal-red-deep, the fields marked invalid) only once the operator tries to go on, so a blank form never opens red. Each step's heading takes focus when it appears.
- Setup's account step (`/setup/accounts`): one column, at most 48rem (42rem for How many and Done), one question at a time, so the first run never opens on a blank form; each step's question and fields sit on one card under the page title. Today sends an operator with no account here (as the setup's last step); the sidebar's + opens it for one account (`?count=1`), and with no roster the sidebar's "No account yet." leads here too. **How many**: "Add your accounts" (or "Add accounts"), a lead saying an account is one of the operator's own, on Reddit, Hacker News, X, LinkedIn or a product forum, whose agents draft replies for the operator to post, then the **Where customers ask** card (the community finder for the product alone, before any account exists, lead "Find first where people ask for what <product> does, then add an account there."), the question as the step's heading, and one to five as a row of 36px toggle chips (radio buttons, the chosen one ink-bordered on paper-warm), then Continue. **Each account**: "Account 2 of 3" (or "New account" for one), and as the lead the three parts in order, numbered, the current one in ink and marked as the current step: Which account, How it sounds, How often it replies. Each part's heading takes focus when it appears. Which account: the Platform as a row of 36px toggle chips (each its 24px account mark and label, the chosen one ink-bordered on paper-warm), then on a forum the Forum address (any page of it will do), then Handle (hinted with what the platform calls it) and Name side by side, Niche and Audience, then Propose the rest (primary, busy while the writer works); a handle the platform does not allow, or one another account has, is refused before the writer reads anything. How it sounds: on a forum, one line on what Stepradar reads there (a Discourse forum it reads; any other it cannot, so the operator pastes threads and links); then Tone, Bio (hinted as one sentence for its profile, which the operator puts there) and the Account bible, then the Affiliation line (hinted as how the account says the operator builds the product, said as written in every draft that names it), all the writer's proposal and all editable; under them the proposal's problems as the operator types, in signal-red-deep 12px, a polite live list; Next (primary, off while there are problems), Propose again (outline) and Back (ghost). How often it replies: a lead saying how many reply drafts the writer prepares a day, how often the product comes up, and that the operator posts each draft; then Replies a day (hinted "Drafts for you to post", or "Off: listens to nobody" at 0) and the Sponsor dial, hinted with an example (at 0.3, at most about 3 in 10 of the week's replies name the product where nobody asked); Create the account (primary, busy while it saves) and Back (ghost). A refusal shows as an error line above the buttons, in a polite live region that stays mounted. **Done**: "Accounts ready" (or "Account created"), the heading "Your accounts are set up." (or "<name> is set up."), one line saying the listener looks for threads every hour, the writer drafts a reply to each one worth answering, and each draft waits on Today for the operator to post it and mark it posted; a second line saying Today also lists the steps only the operator can take, such as a key; the new accounts as rows (32px account mark, name, handle in mono, Open), then Open Today (primary).
- Account page (`/accounts/<id>`): one column of cards, at most 52rem, in the content column; no tabs, the sidebar's row of the account is its only selection. The header: the 40px account mark (working or resting as in the sidebar), the handle as the page title in mono, under it "on Reddit" (or the forum's name), an amber Paused pill while paused, and what waits in the inbox for it ("7 wait in the inbox", alert-amber-deep weight 500, linking to the inbox filtered to it, `/?account=`) or "Nothing waits in the inbox" in ash; at the right Pause (outline) or Resume (primary), busy while its request is out, and a ghost ⋯ button that opens a small panel over the page (paper, mist hairline, rounded xl, a large shadow) holding Delete account with its inline confirm; Escape or a press outside closes it. Under the header a polite 12px line that stays mounted says what Pause did or shows a refusal. Then, top to bottom: **Profile** (its line says the listener and the writer read it): Niche, Tone (a textarea), Affiliation line and Replies a day (a 6rem number field), each a field of its own with its hint under it; once the text differs from what is saved, Save (primary, small) shows at the right of the label, and after the save "Saved" with a check in 12px field-green-deep weight 500 stays there until the next edit; a refusal shows as an error line under the field, in the backend's words. **Where it listens**, with Listen now (outline, small) at the right of its title and its outcome under the header (a green check line, or an error line): on Reddit its line says the extension reads each subreddit every hour, ten at most, then the Subreddits field with Save (primary) beside it, its hint, and after a save "Saved 3 subreddits" with a check until the next edit; then, under a mist rule, each community as a row between mist rules: its name at weight 500 (r/ as Reddit writes it) and at the right in 12px ash "Rules read 2 days ago · No self-promotion" (what they say of self-promotion in graphite, the reason on hover) or "Rules not read yet". On a forum its line says the listener reads the forum's latest threads every hour, and the rows are the categories the listener met, or one ash line saying none yet. **Rules and facts** with its count (its line says the writer reads them before every reply and every message to a switcher): one row on wide screens, stacked on narrow, of a Kind select (Rule, then Fact), the text field labelled for the kind with an example placeholder, and Add (primary); a 12px ash line counting the characters against the limit; a polite line "Added the rule." or "Removed the fact." with a check; then the entries, newest first, between mist rules: the kind in 12px graphite weight 600, the sentence at 14px with its date in 11px ash, and Remove (ghost, small) with no confirm step; an empty one is one ash line. **Posted, last 14 days** with its count (flush): each reply that went out, newest first, a 12px ash line (the community, "posted 3 hours ago", "1 comment" in graphite weight 500 or "no comments") over what it answered at 14px weight 500, underlined in fog and linked out with a small arrow, or "(no link)"; with none, one ash line. **Read, not kept** last, folded: a flush card whose inset collapsible summary carries its count and "Last 7 days" at the right; open, each thread the classifier dropped this week, newest first: a 12px ash line (the community, "dropped 2 hours ago"), its title linked out, why in 13px ash, and Draft a reply (outline, small) at the right (under it on a phone); the thread leaves the list as the writer starts, so a polite line above the list says "The writer is drafting a reply to u/x. It waits in the inbox once written."
- Settings (`/settings`): "Settings" as the page title, then one column of cards, at most 52rem. **Your product** (its line says what every account promotes): the product fields and the profile fields (Components), all problems shown as the operator types, then Save (primary, off while there are problems) with "Saved" and a check in 12px field-green-deep beside it until the next edit. **Claude Code** (its line says the operator's own session classifies, writes and judges on their subscription): an 8px dot and one line, green "A session listens now.", or "No session listens" with when one last answered in ash and, where the agents need one, that nothing is drafted until one does (amber dot; fog where nothing waits on it); then, under a mist rule, "Install the plugin, once, from the folder Stepradar is in:" with `claude plugin marketplace add ./` and `claude plugin install stepradar@stepradar`, and "Then, in Claude Code, run this and keep it running" with `/stepradar:listen`, each command in mono on paper with a mist hairline and Copy beside it. **Chrome extension** (its line says it reads the subreddits and posts the replies the operator approves, in their own Chrome): one line on loading `apps/extension/dist` unpacked, then the address in mono with Copy and when it last asked for work ("Never" in alert-amber-deep), then Make a token (or Make a new token, with a line saying it replaces the one made before); once made, the token in mono on paper-tint with Copy and a line that it shows only once. Every Copy says "Copied" with a check once the text is on the clipboard, or that the browser kept the clipboard.

## 5. Components

- **Button primary**: ink on paper-tint, 2rem high, rounded lg. Hover ink-deep. Under a finger (`pointer: coarse`) every button and field is 40px high, whatever its size on a desk.
- **Focus**: every control shows keyboard focus as a 2px ash ring (5:1 on paper and on the band; fog read 1.5:1 and is never a focus color), inset where a row or a tab would clip it; a field's border turns ash. A card that takes focus (a reply card the last one handed it to) rings the same way.
- **Busy button**: any button whose request is out shows a spinner beside its label, says so to assistive tech (aria-busy) and ignores clicks, a form's submit included; it is never disabled for being busy, since that drops its focus.
- **Field**: the label above its control, the hint under it in 12px ash, outside the label, so the hint describes the control instead of being read as part of its name.
- **Button ghost**: transparent, hover hairline-strong.
- **Button destructive**: signal-red-deep text with a 10% signal-red wash on hover, used only for Delete account, with its inline confirm.
- **Pill**: status tint at 18% background, deep tint foreground, rounded pill, 1.25rem high.
- **Card**: paper over the canvas, a mist hairline, rounded xl, a 1px shadow at 4% ink; 16px padding on a phone, 20px from 640px. Its header is a card title with an optional count chip, one 12px ash line under it, and its actions at the right; a flush card hands its body the full width for a list whose rows pad themselves between mist hairlines; a footer is a mist-ruled band of 12px ash. A card never sits inside another card.
- **Alert**: what the operator must see before the rest of the page. A full 1px border at 35% of the tone's tint and a 7% wash mixed in sRGB (so blue never drifts green through the hue wheel), the tone's filled Phosphor icon (Info, Warning, WarningCircle, CheckCircle) in its deep shade, a title at weight 500 and one line in graphite, and at most one action at the right (under the words on a phone). Tones: danger (signal-red) for a failure, warning (alert-amber) for what waits on the operator, info (note-blue), success (field-green). Never a side stripe.
- **Collapsible**: what the operator opens only when needed. A `details` with a caret that turns 90° over 150ms, the summary at 14px weight 500 in graphite with its count chip and an optional 12px ash line at the right; nothing interactive sits in the summary.
- **Count chip**: a number beside a title or a tab, 11px mono graphite on hairline-strong, fully rounded. Never a status; a count that waits on the operator is the sidebar's amber count.
- **Input / Textarea**: hairline background, rounded lg, 2rem high, the placeholder in ash (4.5:1 on the band). A textarea grows with its text up to 60% of the window, then scrolls (`field-sizing: content`, the text's scroll height where a browser lacks it), so a draft is read whole. Under a finger the text is 16px, since a phone's browser zooms the page into a smaller field.
- **Account mark**: the platform's logo (Phosphor RedditLogo, XLogo or LinkedinLogo, bold, at 55% of the chip; Hacker News, which Phosphor lacks, is its Y set bold at the same size; every forum shares ChatsCircle, since the forum's name says which) in graphite on a round paper-warm chip with a mist hairline, always beside the account's name or handle (written as its platform writes it: @ada on X and on a forum, u/ada on Reddit, in/ada on LinkedIn, bare on Hacker News), which say whose it is, so the mark is hidden from screen readers. Sizes: 18px in a card's account label, 28px in the sidebar, 32px in lists, 40px in the account header. An account whose agents are working (a job queued or running) carries an 8px note-blue dot on the chip's bottom-right corner, ringed in paper. A paused account's logo is fog, and its chip carries no dot even with jobs waiting in its queue.
- **Inline confirm** (Delete account): a destructive action that cannot be undone asks under its own button, not in a modal: one sentence that says what is deleted and what is not ("The account on its platform stays as it is"), then Cancel (ghost) and the destructive button. Focus moves to Cancel when the question opens, and Cancel hands it back to the button. The confirmed action removes the line the button sat in, so focus moves to a status line that stays mounted (tabindex -1, a polite live region) and says what happened, never to the top of the page.
- **Product fields** (setup, Settings): Product name and Website side by side on wide screens (an address typed without its scheme reads as https; the hint says the writer reads it to propose the profile), then "What it does, in one sentence" with its `len / 200` counter on the label row and an ash hint that the accounts say it in their own words, never as an ad read. Checked by the shared `sponsorProblems`, the same words the backend refuses with. In Settings they sit under "Your product" with the profile fields, all problems shown as the operator types and Save off while there are any.
- **Profile fields** (setup, Settings): the product profile (CONTEXT.md). A row with Propose from the website (outline, busy while the writer works) and one 12px ash line beside it in a polite live region: that a proposal replaces what is here, "Reading the website…", "Proposed from the website. Change anything.", or that it was proposed from the name and the pitch alone with why the website was not read; a refusal as an error line under the row. Then Competitors and Search terms as comma-separated inputs, each hinted with its limit and how it is searched. In the setup they are a step of their own, "What should Stepradar search for?", after the key, since the writer proposes with it: Save and build your accounts (primary) and Back (ghost); either field may stay empty.
- **Clamped text**: someone else's words (a thread, a comment, a switcher's post) clamped to four lines (six on a switcher card) with "Show the whole thread" (or comment, or post) under it in 12px graphite weight 500, underlined in fog, and "Show less" once open; the control shows only when the clamp hides something.
- **Undo window**: Skip and Let go, which sit beside the action that matters, wait six seconds before they are sent. The card shrinks to one row in its place: what happened ("Skipped @kai's post.") as a status and Undo (ghost, small), which takes focus and, clicked, puts the card back with focus on the button that left it. Leaving the page sends it at once; a closed tab sends nothing, which leaves the item waiting. Contacted and I posted it are deliberate and go at once.
- **Empty states**: one sentence and one action. No illustrations.

## 6. Motion

Respect `prefers-reduced-motion`: under it every animation and transition collapses to an instant. Buttons and cards ease their colors over 150ms (ease-out-quint); the sidebar's width eases over 200ms; no spring on UI.

Nothing loops.
