---
name: Stepradar
description: The category standard, made to Linear's level of craft. White to work on, a cool grey sidebar, one indigo accent, colour otherwise only for state, and less shown at once.
colors:
  paper: '#ffffff'
  paper-tint: '#f9f9fa'
  paper-warm: '#f1f1f4'
  mist: '#ebebef'
  fog: '#e1e1e6'
  smoke: '#a1a1aa'
  ash: '#6b6b76'
  graphite: '#3c3d44'
  ink: '#1f2023'
  ink-deep: '#111113'
  hairline: '#00000009'
  hairline-strong: '#00000011'
  accent: '#5e6ad2'
  accent-deep: '#4c57c2'
  accent-soft: '#eef0fb'
  focus: '#5e6ad2'
  field-green: '#16a34a'
  field-green-deep: '#15803d'
  field-green-soft: '#f0fdf4'
  signal-red: '#dc2626'
  signal-red-deep: '#b91c1c'
  alert-amber: '#d97706'
  alert-amber-deep: '#92400e'
  alert-amber-soft: '#fef8ec'
typography:
  heading:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '1.375rem'
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: '-0.015em'
  title:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: '-0.003em'
  body:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 'normal'
  label:
    fontFamily: 'Inter Variable, Inter, system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: 1.5
    letterSpacing: 'normal'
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
  pill: '9999px'
spacing:
  unit: '0.25rem'
  row: '0.625rem 0.75rem'
  bar: '2.75rem'
  section: '2.5rem'
---

# Design System: Stepradar

## 1. Overview

**The category standard, on purpose.** The studio looks like the tools its operator already works in, made to Linear's level of craft: white, one accent, no decoration (PRODUCT.md, Brand Commitments). Nothing on screen asks to be learned. What makes it Stepradar is the restraint: less is shown at once.

**Less at once.** The operator's complaint was noise, so noise is treated as structure, not styling:

- Each screen has one primary action, in the accent. Everything else is outline or ghost.
- A list row is two lines: a title, then where and when in ash. The judge's sentence, the measures and the reasons sit one fold away.
- Colour means state and nothing else: amber waits on the operator, green works, red failed. The accent marks the primary action, the selection and focus.
- A page's intro is at most one line. A section is a title and its body on white, never a card on a grey ground.
- How Stepradar stands is one line at the foot of the sidebar, not a panel. Activity has its own page.

Rejected: dashboards of equal widgets, colored KPI tiles, cards inside cards, a status strip per service, eyebrows over headings, mono as a costume for "technical".

## 2. Colors

**Surfaces.** White (`paper`) to work on, every page. The sidebar is `paper-tint`, the one second neutral layer. Hover and the selected row are `paper-warm`; the current nav entry and the selected account are `hairline-strong`. Hairlines are `mist`; control borders are `fog`.

**Ink.** `ink` for titles and the words the operator reads, `graphite` for body under a title, `ash` for meta, hints and counts (5:1 on white). `smoke` only for disabled marks.

**The accent** `#5E6AD2`: the primary button, a link, the current tab's ring, the selected platform, keyboard focus, text selection (`#DCDFF7`), the workspace mark. Never a status.

**State.** Amber `#D97706` for a dot or an icon only, its words in `alert-amber-deep` on `alert-amber-soft` (a blocker's strip). Green `#16A34A` for working and done. Red `#DC2626` for a failure, its words in `signal-red-deep`. A state is a dot and a word, never a filled surface beyond a blocker's strip.

**Light only.** One theme, read in daylight (`color-scheme: light`).

## 3. Typography

One family, Inter, 13px base. Mono (JetBrains Mono) only for what is typed literally: a command, a token, a folder, a guide being edited.

- **Page title** 14px 600, in the 44px bar.
- **Heading** 22px 600, tracking -0.015em: the open item's title.
- **Section title** 14px 600 (`text-title`), with its count in ash beside it.
- **Row title** 14px 500, one line, truncated.
- **Body** 13px, line-height 1.5; a draft or a message 14–15px at 1.6.
- **Meta and labels** 12–13px in ash, sentence case. A group's name (Accounts, Replies) is 12px 500 ash, never uppercase.
- Prose (a paragraph, a list's line, a fact's answer) wraps `pretty`, so no sentence ends on a word alone.
- Counts are tabular figures in the body face.

## 4. Layout

**Shell.** The sidebar, 220px, `paper-tint` with a `mist` rule at its right, sticky. Top to bottom:

- The workspace: the product's initial on a 20px accent square and the product's name (`sponsorName`). It is the button that folds the sidebar to a 56px rail and opens it again. Below 768px the sidebar is always the rail, and the button opens it over the page with a 20% ink scrim; a link, the scrim or Escape closes it.
- Nav, 30px entries, a 16px stroke icon in ash (ink when current): Inbox, Activity, Backlinks, Prospects, AI answers. A count of what waits sits at the right in ash; on the rail it is an accent dot.
- Accounts: the group's name, then a row per account, its platform's logo bare in ash (a green dot on its corner while its agents work) and its handle, the forum's name in ash at the right, or a count of what waits for it. Add account last.
- The foot: one status line, then Help and Settings. The line names the most pressing of: "Claude Code isn't listening" (amber, to Settings' Claude Code section), "Waiting for Chrome" (amber, to Settings' Chrome extension section), then the agents: Working (green), Waits on you (amber) or Idle (grey), to Activity.

**The page bar.** Every page opens with a 44px bar over a hairline: the page's title, its tabs (26px bordered buttons, the current one on `paper-warm`, each with its count in ash), and at the right its one primary action. Under it either a list beside the open item or a body column.

**Body column.** At most 50rem, 24px in from the bar on a phone and 40px from 640px, sections 40px apart.

**List and detail** (Inbox, Backlinks, Prospects, AI answers, an account's communities, Settings). The list is 22.5rem wide with a hairline at its right, its rows 10px by 12px on an 8px radius, the open one on `paper-warm`. The open item takes the rest, 32px by 40px of padding, at most 42.5rem wide. The first item opens by default on a wide screen; the open item is in the address. On a phone the list is the page and an item opened takes it, with a way back. A page that holds many of a thing shows them this way, one open at a time, never as a column of cards: its rows may stand under a group's name in the list (the inbox's kinds; Kept, Proposed and Find more under Segments).

**Inbox** (`/`, the home). The bar: "Inbox", a tab per kind that holds something (All, Replies, Comments, Switchers, Backlinks, Prospects) once two kinds do, since All beside the one kind would name the same list twice, and, with more than one account, an account select at the right; both are in the address (`?kind=`, `?account=`). Each blocker is a strip under the bar: an amber or red dot, its title and what to do in one line, its one action at the right (Copy the listen command, Open Settings, Open its page, Retry). Then what the last action did, with Undo while a Skip or a Let go waits. The list groups the items by kind under the kind's name (under a kind's own tab the tab names it), the backend's order within each, so what opens after an action is what shows next. A row: the title (a comment's in quotes), then place · handle · age, or "stale in 3 h" in amber, "Posting…", or "Post failed" in red; a comment's row says when its answer is drafting or will not come. Nothing waits: what Stepradar is doing, in a few sentences, with a link to Help. The pointers ("Where your results point", up to three, each a sentence and one link to the Prospects tab that acts on it) are a card above that when nothing waits, and a section under a hairline at the foot of the list, under an eyebrow, while items wait; nothing shows while there is none.

**The open reply.** The meta line (place · author · when · reach · Google's place) with "Open on Reddit"; the thread's title as the heading; the post itself clamped to three lines with "Show the whole post". Claude's call in one line with its dot (green to post, amber to ask first or skip) and Brief again. Then the draft box: "Your reply as u/name" in ash, the text at 15px with no field border, the link to paste for a forum, and the foot past a hairline: Skip… at the left, Copy and the one primary action at the right (Post to Reddit, or I posted it). One ash line under the box says how it goes out. Under it, folded: Why this draft (Claude's why and the judge's sentence), Before you post, Alternatives (open when Claude recommends one), What Claude read, and Talk it through with Claude (open once there is a conversation). The first draft opened shows its three steps once, in a box over everything.

**Backlinks** (`/backlinks`). The bar: a tab per status that holds something (To write to, Written to, Lost, Live, Let go) and Searches; Find backlinks at the right, primary. The list: each backlink's page title, then host · Google's place · round-up; under it in ash how the last pass went ("Last pass 2 days ago: 10 backlink searches, 13 pages read, 4 kept.", then in a sentence of its own the results Google gave no address for) and what came of the outreach in plain figures. The open backlink: found when, with Open on its site, in one run of text; the page's title as the heading; who reads it in a line; on a page the operator added that a pass would have passed over, "A long shot:" and why, in amber; Details folded (what was measured, where the product would sit, what it names, how to reach the site); then the message box: the label and Copy and Open in mail app, the subject on its own row, the text, and at the foot the drafting step at the left and what the operator did at the right, Let go last. The Searches tab holds the backlink searches and the affiliate program in the body column, and is where the page starts while no search is saved.

**Prospects** (`/prospects`). As Backlinks: To write to, Written to, Let go, and Segments, where the page starts while there is none. A row: the organization, then host · segment. The open prospect: why it may need the product, "On their page:" with the evidence quoted, "Approach:" in a sentence, "Write to" with who, where it was found and why them, the others its site names folded with why each, Details folded (its segment, where Google placed it and its fit, what it does), then the email box. A prospect written to says what was heard from it, or asks for it to be marked, with They wrote back, They signed up and They said no (Not after all takes a mark back). The Segments tab is a list beside the one thing open, so one segment is read at a time. The list groups its rows under three names: Kept (who, then what came of its prospects and its language, or "Finding prospects…" while its pass runs), the ones that answer first; Proposed (who, then the judge's read in words, the language and the country); and Find more: Talk it through with Claude, Research segments (with how the last research stands) and Add your own, the last two gone while no more segments can be kept, which a line under the list then says. The first kept segment opens by itself, else the first proposed one, else the segment chat. A kept segment, open: "Kept" with the language and country over its name; its results in a line ("6 found · 1 to write to · 4 written to · 2 wrote back"), in ink once one wrote back; why they need the product; the research judge's read where it has one (Likely, Possible or A long shot, and why); its signs, who to write to, approach and prospect searches folded under Details; then a box with how its last pass went as Backlinks says it and when the next runs by itself, Find prospects, primary, and Edit at the right, which opens the form in its place. A proposed segment, open: "Proposed" with the language and country over its name, why they need it, the judge's read, "Approach:" in a sentence, Details folded, then a box with Keep, primary, Edit, and Drop at the right. The segment chat, open ("Find segments with Claude"): the last three turns with the earlier ones folded, You and Claude as in the draft chat, Claude's questions back as a list, under an answer the segments it proposed as rows (who, the likelihood in words, Open and Keep) and what it dropped when asked, then the message box (⌘ Enter sends) and Start over. Research segments, open: what the research does in a sentence, how the last one stands (a failed one as a red alert), and its button. What a step did (Kept, Saved, Removed, Dropped) is said in the line under the bar, and a segment just kept or saved opens.

**Activity** (`/activity`). The bar's right says the state with its dot and the next look ("Idle · next look 16:15"). The body: Now, Next (with Listen now) and Today, each a section title over a timeline (a mist rule, an 8px dot per row: fog ran, green runs now, hollow next, amber waits, red failed), times at the right in ash, the day's totals in a line at the end.

**Account page** (`/accounts/<id>`). The bar: the platform's logo, the handle, "on Reddit" in ash, Paused when paused, how many wait for it in the inbox (a link, amber; nothing while nothing waits), then a tab per thing the account has, each with its count (Subreddits on Reddit or Categories on a forum, Searches on Reddit, Posted, Nobody found, Passed on, How it writes), and Listen now, Pause and the menu at the right. The tab and the open community are in the address (`?tab=`, `?community=`), and the page starts where the account listens. What Listen now, Pause, Remove and Add did is said in the line under the bar. Subreddits and Categories are a list beside the open community. A row: the community, then what its rules say of naming the product ("Can mention your product", "Can't mention your product", "Rules don't say", or "Rules not checked yet") and what was read and found there. On Reddit the list ends, past a hairline, with Edit subreddits and how many of the most it listens in; under the rows in ash, how the account listens. The open community: "Subreddit" or "Category" and when its rules were checked over its name; what the rules say with its dot (green can, amber cannot, fog do not say) and "Why:" in a sentence; what was read and found; the rules as read, clamped to six lines with "Show all its rules"; and on Reddit, Remove. Edit subreddits, open: the one field the subreddits are named in, then the subreddits search found someone in, each with Add. A forum with no category yet says so in one line. The other tabs are the body column: Searches (the queries and what each read, with Propose searches and Edit searches), Posted in the last 14 days, Read, nobody found and Passed on by Claude (a thread's title its link out, why under it, and its ask a ghost label at the right), and How it writes (the profile, then the rules and facts).

**Settings** (`/settings`). A list beside the open section, which is in the address (`?id=`). The rows: Claude Code and the Chrome extension first, each with how it stands ("A session listens now", "Last asked for work 2 minutes ago"), then Your product with its name, Writing guides and Competitor communities. Claude Code opens by itself. The open section: its title and what it is in a line, then for Claude Code and the Chrome extension a status line over the fold of its setup, and for the others their fields. The sidebar's line and the extension's blocker open their section.

**Help.** The bar and the body column: what Stepradar does, a day in five steps, working a draft, Activity and the foot of the sidebar, what waits on the operator, the words it uses, each text at most 65ch.

**AI answers** (`/ai-answers`). The bar: Answers with how many AI questions there are, and Questions; Ask now at the right, primary. Answers is a list beside the open AI question. A row: the question, then whether its newest AI answer names the product ("Names Formstep", "Leaves Formstep out", "Google showed no AI Overview") and when it was read, or "Not asked yet". Under the rows in ash, how the last pass went and when the next asks (a failed one as a red alert), and that the answers are read weekly, signed out. The open AI question reads as a chat nobody types in (ADR 0024): the earlier answers first, a folded line each with when it was read and, with its dot, whether it named the product, the last three until the operator asks for the rest; the question as the heading, a `paper-warm` bubble at the right, at most 85% wide; then the newest answer at the left beside Google's mark in a hairline circle: its text clamped to six lines with "Show the whole answer", then what it names with its dot (green when it names the product) and when it was read; then, as a section of its own, Pages it cites with their count and a line on what adding one does, which on a narrow screen take the mark's column too. A cited page is its host and title as a link out, with Add to backlinks, a ghost label, at the right. The label says "Reading the page…" while it does, and what came of it is said in the line under the bar; a page that was not added also says why in red under its row. A page with nothing to add says why there in ash ("Video", "Reddit thread", "Your own site"), and one whose site has a backlink links to it ("In backlinks", "Written to"). The Questions tab holds the AI questions in the body column, and is where the page starts while none is saved.

**Setup** (`/setup`). No sidebar: the steps at the left (a 24px round number, the accent while current, green once done, its title over an ash hint), the current step in a bordered box beside them with its title at 18px, its lead in one line, its fields, and Back and Continue in the box's foot.

Every page names its browser tab after its title ("Settings · Stepradar"; the inbox with what waits, "Inbox (3)").

## 5. Components

- **Button**: 30px (26px small), 6px radius, 13px 500. Primary: the accent, white text, hover `accent-deep`. Outline: white with a `fog` border, hover `paper-warm`. Ghost: graphite text, hover `paper-warm`; a row's action in a long list is a ghost label that meets the column's right edge, never a box per row. Destructive: `signal-red-deep` text, used only for Delete account with its inline confirm. Busy: a spinner beside the label, aria-busy, ignores clicks, never disabled for being busy. Under a finger every control is 44px.
- **Focus**: a 2px accent ring, 2px out, on every control and link, inset where a row would clip it. A field's focus is its border in the accent with a soft accent ring.
- **Field**: white, a `fog` border, 6px radius, 32px high; the label above in 13px 500 ink, the hint under it in ash, outside the label. The name of a part of a section (Subreddits, Searches) reads as a label. A textarea grows with its text up to 60% of the window. Inside a box (a draft, a message) a field drops its border and runs to the box's edges.
- **Box** (`surface`): white, a `mist` border, 10px radius, no shadow. Holds what the operator edits and sends; its foot holds the actions past a `paper-warm` hairline. A bordered block that is no draft (a segment, a form, `card`) pads 16px on every side.
- **Section**: a title with its count, at most one line under it, its actions at the right, its body on white. Its rows and their hairlines keep to the column's edges. Never nested, never boxed.
- **Fold** (Collapsible): a `details` with a caret that turns over 150ms, the summary 13px 500 graphite, its count in ash. What is folded is the reason or the measure, never the action. What it holds to read hangs 20px in, under the summary's words; a form keeps the column's edge. Folds that follow each other are one list with a hairline between them.
- **Link out**: a title that opens its page elsewhere carries a 12px arrow in ash; the underline comes with the pointer.
- **Blocker strip**: full width under the bar, amber or red as above, its action at the right.
- **Alert**: what a section must say first: a 6% wash of its tone with a 25% border, its filled icon, a title and a line. Amber waits, red failed.
- **Pill** (Paused): a fog-bordered chip, its word in `alert-amber-deep`.
- **Status line**: an 8px dot beside the first line of its words, green works, amber waits, fog not needed.
- **Count**: tabular figures in ash, no chip.
- **Account mark**: the platform's logo, bare in ash in the sidebar and the bar, on a round chip on the rail. A handle beside it says whose it is, so the mark is hidden from screen readers.
- **Inline confirm** (Delete account): asks under its own button, never in a modal; focus moves to Cancel and back.
- **Undo window**: Skip and Let go wait six seconds; the item leaves the list, the next opens, and the inbox's line says what happened with Undo.
- **Character counter**: shows from 80% of the platform's limit, ash, `alert-amber-deep` from 90%, `signal-red-deep` past the limit.
- **Empty states**: one sentence and at most one action, in ash at the body's 13px. The empty inbox says what Stepradar did.

## 6. Motion

150ms ease-out-quint on colors; 200ms on the sidebar's width; no spring. A line that arrives in Activity's Today while the page is open comes in once from 6px above. Nothing loops. Under `prefers-reduced-motion` every transition is instant.
