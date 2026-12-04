# ADR 0008: Signals and drafts, nothing else

**Status**: accepted, 2026-11-17. Narrows ADR 0006 and ADR 0007. Decision 4's "the chat goes" is amended by ADR 0012: a chat comes back on one draft at a time, to improve or question it. Decisions 1 and 3 are amended by ADR 0014 (2026-12-04): backlinks, the pages the sponsor's customers read, are kept beside the signals and ordered by Google's position and a traffic rank.

## Context

A day after ADR 0007, the operator asked whether Stepradar does its job and what it could drop, to be one thing done well: signals and drafts that work. The live workspace said where it fails. On the n8n and Make forums, 19 sweeps after ADR 0007 read 135 threads and kept none; the one switcher they found was a job post that named Tally in a client's stack, which the classifier itself called "no complaint about it". The Reddit account never listened: its app keys were never set, Reddit has asked for approval of every new OAuth token since November 2025, and its public JSON and RSS answer 403. None of the 23 replies stored was posted. The drafts the judge passed read well; there were almost none worth writing, because the places it listened hold few buyers.

Most of the code still served posts, reach and strategy (ADR 0007, consequences): a planner, launches, round-ups, a weekly strategy review, a report of karma and followers, tracked links, a chat that turned messages into directives, an agents' discussion. None of it finds a buyer or writes a better reply.

## Decision

1. **A signal is someone who may become a customer**: a found thread the listener keeps (CONTEXT.md, ADR 0007), answered by a judged reply, or someone stuck with a competitor (a switcher). The researcher's signals for posts go: its hourly poll, the search suggestions, the morning brief, the problem log, freshness and standouts.
2. **Posts go.** The planner, the cadence, the week, launches, round-ups, the last check, the post writer and its judge, the post pages, and with them the tracked links and the bio link, which only posts carried, and the worker's `/go/:slug`.
3. **Reach and strategy go.** Metric and account snapshots, reports, the growth line, the leak, consistency, what works, the weekly strategy review, the journal, the goal note and the learnings, the agents' discussion and its suggestions, and the sponsor dial's ramp. A posted reply keeps what counts after it went out: whether someone answered it.
4. **The chat goes; the writer reads one list per account.** The operator's rules and facts, written on the account's page. Active directives, facts and rules carry over into it.
5. **Discovery reaches past the platform readers.** A web search on the operator's key finds threads anywhere: Reddit without its API, any forum, and threads that rank on Google, which AI answers cite. Its queries come from the product profile: each competitor with the words of someone choosing or leaving a tool, and what people call what the sponsor does. A thread it finds where no reader reads the whole thread (Reddit) is a signal that waits for the operator's paste: the writer never drafts from a snippet (ADR 0006).
6. **A community finder** proposes where an account should listen, from where the web search found buyers.
7. **The listener learns from the operator.** A skip says why, and the classifier reads the account's last threads the operator kept or turned down as examples.

## Consequences

- Stepradar's day is: the listener keeps a few threads with a customer in them, the writer drafts and the judge reads a reply to each, the switchers wait to be written to, the operator posts by hand, and a comment under a posted reply comes back with a drafted answer.
- X and LinkedIn are pasted, as before; nothing plans for them.
- The tables of posts, links and clicks, snapshots, signals, the journal, suggestion rounds, messages and directives go, and so do the fields that pointed at them. A one-off migration carried the operator's words into the account's list first (docs/plan.md, slice 42).
- A web search costs the operator a search key and a daily cap of queries. A missing key stops only the web search, said once on the checklist.
- A Reddit thread found on the web is read from its title and the search engine's snippet, so the classifier reads less there than on a forum, and a reply waits for the paste.
