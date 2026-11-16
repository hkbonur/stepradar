# ADR 0006: Signals and replies first; posts on request; no experiments

**Status**: accepted, 2026-11-16

## Context

After the first week on the live workspace (five accounts, four of them on product forums), the operator read what Stepradar did on its own. It planned two weeks of posts for every new account and another week every Monday, wrote each post the day before it was due, and started a reply style experiment on every account, which then gave each heard thread "a tip" or "a question back" in turn, whatever the thread needed. Meanwhile the replies, which are how a new account earns its place in a community, were written from the first 150 characters of a thread, without the answers it already had, and nobody read them before they reached the operator.

The operator asked for a simpler product: signals, and replies to other people's threads that are worth posting. Posts only when asked for. No experiments.

## Decision

1. **Replies come first, and each one is judged.** The listener keeps a found thread only when the classifier scores it at least `REPLY_FIT_MIN` (shared replies.ts). The writer reads the whole thread and, where the platform's reader reads it (`discussion`), what was already answered, just before it writes. A judge then reads the draft as the thread's author and the place's regulars would: does it answer what the thread asks, does it add something the discussion does not hold, would a careful practitioner stand behind every claim. A draft that fails goes back to the writer once with the judge's fix; a second miss passes on the thread with the judge's reason. A draft that passes carries the judge's one sentence on what it adds, which the operator reads beside it. The writer chooses how to answer and how long from what the thread needs; no rule gives it a style in turn.

2. **Posts are made only when the operator asks.** No cron plans a week, and creating an account or meeting a first community plans nothing. The operator asks: Plan this week, Make a post on a signal, a chat message, or an accepted suggestion. A post asked for is still written the day before it is due and judged as before.

3. **Suggestions come from a discussion the operator asks for.** On request (the Signals page, one account at a time), the researcher, the analyst and the writer each say their part in turn, from the account's fresh signals, the problems people keep asking about and what the account already posted; then one list of at most five suggestions is drawn from what they said: a reply to a thread or to a comment under the account's own post, or a post. Each suggestion cites a stored signal. Nothing is created until the operator takes one, and a reply taken is written and judged like any other.

4. **No experiments.** Nothing is tested in turn: no variants, no decisions, no defaults per dimension, no Experiments page. The weekly strategy review keeps what it learned from plain numbers: the weight of each pillar and each community.

## Consequences

- A day's reply budget is spent on fewer, better threads. A quiet forum can pass a day with no draft.
- Each reply costs up to four writer calls and two judge calls on the operator's Anthropic key, where it cost one. The budget caps the number of replies a day.
- A judge is a model reading a model: it catches a reply that answers the wrong question, repeats an answer or leans on a claim the thread does not support. It cannot check a fact against the product's documentation. The operator still reads every reply before posting it, and on Reddit, the forums and Hacker News rewrites it in their own words (ADR 0004).
- What an account does on each former dimension is fixed: the house defaults the catalog's controls described. A change to one is a change to the code or a standing directive in the account's chat, not a test.
- The experiments, the journal entries that said one started and the fields that pointed at one were cleared from the live workspace by a one-off migration, and the schema dropped them (docs/plan.md, slice 36).
- The names of the sponsor's profile (its competitors, what people call what it does) are searched as phrases on a forum, in topics and in the answers under them. A post that recommends a competitor is heard as the post a reply answers; where the community's rules and the sponsor dial allow, the reply may say what the sponsor does differently, with the affiliation line, and never a word against the competitor.
- An account that posts nothing unless asked has no "posts due", so Today no longer says an account fell behind its week.
