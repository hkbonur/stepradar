# ADR 0013: X and LinkedIn, searched through the extension

**Status**: superseded by ADR 0023, 2026-12-06, except the amendment of 2026-11-29 (an account's own searches), which stands for Reddit. Accepted 2026-11-27; amended ADR 0010, decision 1 (Reddit and forums the only platforms).

## Context

The operator asked for X and LinkedIn back, to find people asking for "Tally alternative" or anything else the product profile names. ADR 0010 took both out with their readers, their draft shapes and their link parsers; neither ever had a real reader. Neither site has a free search API: X's search is a paid API tier, and LinkedIn lets only approved partners read posts. ADR 0010 keeps Stepradar free of stored keys, and ADR 0009 already reads Reddit in the operator's signed-in Chrome through Stepradar's extension, where Reddit's own search stands in for the web search (ADR 0010, amended in slice 63).

Both search pages were read on 2026-11-27 in the operator's signed-in Chrome, for `"Tally alternative"`:

- **X** (`x.com/search?q=…&f=live`, Latest) draws its results with JavaScript after the page loads. Each post is an `article` with the test id `tweet`; its words are in `tweetText`, its link and time in the `<time>` under its author's name (`/<handle>/status/<id>`), its likes in the like button's label ("2 Likes. Like"). A quoted post sits inside the one quoting it. Latest brought posts of any age, from 2024 on, so the query carries X's own `since:` operator.
- **LinkedIn** (`linkedin.com/search/results/content/?keywords=…&sortBy="date_posted"&datePosted="past-week"`) runs its new search page: class names and component keys are opaque, no element carries `data-urn`, and the page was in Norwegian, so every label and relative time ("1 d", "1 u") is in the reader's language. The post's id is in the id of its text, `translatable-commentary-…(…shareId=<id>…)`; its whole text is in the test id `expandable-text-box` even where the page cuts it short; its reactions are the number on the button with the `thumbs-up` icon; `/feed/update/urn:li:share:<id>/` opens the post. A LinkedIn post id's first 41 bits are the millisecond it was made, which matched every relative time shown.

The capture could read the pages' structure but not hand out their HTML, so the extension's fixtures are rebuilt from that structure, with made-up people and words.

## Decision

1. **X and LinkedIn are platforms again** (CONTEXT.md, Platform), each with the operator's own account: an X handle, a LinkedIn profile by its slug (`linkedin.com/in/<slug>`). They are feeds, not communities: a post there is said to its author's followers, so it has no community, no community's rules and no subreddits to list. The setup's "where to listen" step has nothing to fill in.
2. **Read only through the extension, only by search.** Each hourly sweep asks the extension one request (`search_x` or `search_linkedin`) for the same few profile queries in turn that Reddit's search asks (shared `profileSearchQueries`, `queriesOfSweep`). The extension opens each query's search page in its minimized window, waits up to 15 seconds for the first result to draw, and reads every post from the page itself: no post is opened, and nothing is read but the search. A post is kept once, by its id, since the sweep's look-back (three days), at most ten over all queries. The site's sign-in page fails the request with "Sign in to X in this Chrome first". The readers use the sites' test ids, ids and icon ids, never their class names or words, so they hold in any language.
3. **The operator posts by hand.** The extension posts nothing on X or LinkedIn, and never likes, follows or reposts. The draft is written to the platform's limit (280 characters on X, counted the way X counts a link, 1,250 on LinkedIn); the operator copies it, posts it from their account, and gives its link with I posted it. No comment under it is read and no match runs there.
4. **Heard like Reddit's search.** A post found becomes a heard thread with no title and no community, its likes or reactions for its reach, counted under the query that found it on the account's page. An author is a switcher as anywhere else; a LinkedIn author is a person by slug or a company page as `company/<slug>`.
5. **Protocol 6.** The two new request kinds need an extension that knows them, so the backend, the studio, the plugin and the extension speak protocol 6; the operator rebuilds and reloads the extension, whose manifest now reads `x.com` and `www.linkedin.com`.

## Consequences

- **Both sites forbid automated reading in their terms, LinkedIn most firmly, and either may restrict or ban the operator's account for it.** The operator accepted that risk for their own accounts on 2026-11-27, as ADR 0009 did for Reddit. The pace is a person's: a few search pages an hour per account, three to five seconds apart, in their own signed-in Chrome.
- The readers were written against the live pages' structure, but the extension itself has not yet read either site: a minimized window may not draw X's or LinkedIn's results, which load with JavaScript, the way it draws old.reddit's. The first live sweep proves it or says why it read nothing.
- Either site can change its page at any time. A changed page reads as no results, not as an error, unless it is not the search at all; a sweep that keeps finding nothing on a busy query is the sign to look.
- X's search counts likes in the label; LinkedIn shows no exact count past what its button says, so reach there is a rough number.
- A post's discussion (the replies under it) is not read, so the writer is told it was not shown the answers, as on a Reddit post found before slice 63.
- An install with an older extension fails each X or LinkedIn search until the extension is reloaded.

## Amendment, 2026-11-29: an account's own searches

Decision 1's "nothing to fill in" and decision 2's "the same profile queries" are amended (docs/plan.md, slice 75). Over the first days the profile's queries kept no one on X or LinkedIn: what a quoted competitor phrase finds there is mostly other products' adverts, and a search term alone finds vendors and job ads. Each account on Reddit, X or LinkedIn may keep its own searches, written in its site's search words (X's `-filter:links` and `lang:`, LinkedIn's `AND`, `OR`, `NOT`), asked as written after the sponsor's name; while it keeps none it asks the profile's. Claude proposes them per site from the product, its website and what each search read and found, and the operator saves them. The extension's request is unchanged: it was always a list of queries, so no protocol bump.

