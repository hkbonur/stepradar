# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Stepradar finds the people who may become customers of the operator's product (the sponsor) on Reddit, X, LinkedIn and product forums (the n8n Community), and drafts what to say to them. It also finds backlinks, pages on other sites whose readers may need the sponsor, in Google's results read signed out, and drafts the message to each site; and it finds prospects, organizations whose own sites show they may need the sponsor, with who to write to as the site publishes it, and drafts one email to each: signals, backlinks, prospects and drafts, nothing else (ADR 0008, ADR 0014, ADR 0020). A step-by-step setup names the product, connects Claude Code and the extension, and adds the operator's own accounts; its agents listen for threads with a customer in them and draft replies a judge has read, keep the people stuck with a competitor (switchers) for the operator to write to, match what the operator posted by hand, draft answers to the comments under it, and list what waits in the inbox; a weekly backlink pass keeps backlinks, and a live check reads their pages after the operator wrote; a segment research proposes segments, the operator talks them through with Claude in the segment chat, a weekly prospect pass per segment keeps prospects (ADR 0021), and what the operator marks as heard from the ones they wrote to is counted per segment and pointed at on the inbox (ADR 0022). The operator's Claude Code session does the thinking; Stepradar holds no keys (ADR 0010). Stepradar posts nothing on its own: on Reddit its extension posts a reply the operator approved with Submit, and elsewhere the operator posts by hand (ADR 0009). On X and LinkedIn the extension only searches (ADR 0013); on Google it only searches, signed out in an incognito window, and the operator sends each message to a backlink's site or a prospect from their own mailbox (ADR 0014, ADR 0020). The code got there from the video personas slice by slice (`docs/plan.md`).

- `PRODUCT.md` — positioning. `DESIGN.md` — visual language.
- `CONTEXT.md` — domain glossary. Use its canonical terms (account, customer, signal, thread, draft, reply, item, switcher, match, comment, community, place, rule, fact, blocker, inbox, session, job, provider, platform reader, backlink, backlink pass, round-up, follow-up, site answer, ranked thread, prospect, contact, people, evidence, approach, segment, segment research, segment chat, proposed segment, heard, results, pointer, prospect search, prospect pass) in code, copy, and commits, and avoid the words it lists under _Avoid_. The sponsor is the operator's own product, stored on the workspace (`sponsorName`, `sponsorUrl`, `sponsorPitch`); never hard-code one in copy or prompts. The demo seed's sponsor is **Formstep** (never "Formbase", never "form-based").
- `docs/adr/` — decisions and why. New work is recorded there, with its terms in `CONTEXT.md`.
- `docs/plan.md` — the old build plan, kept as history: what slices 0 to 75 did and left for later. Code comments and ADRs cite it by slice. Never add to it, and never create another plan file under `docs/`.

## Commands

pnpm 11 + Turborepo, Node 24.21.0 (`.nvmrc`).

```bash
pnpm stepradar            # one command for an install (ADR 0009): a local backend with no Convex account on its first run, real mode, the extension and plugin built, backend and studio running
pnpm backend:up           # docker Convex on :3220/:3221, admin key, push functions (packages/convex/.env.local)
pnpm backend:push         # push packages/convex again after a change (convex dev --once)
pnpm backend:down         # stop the container (data volume stays)
pnpm seed                 # demo workspace (Formstep), accounts, drafted replies, a switcher; only on an empty backend
pnpm dev                  # studio app on :3300 + convex dev watcher
pnpm build
pnpm test                 # Vitest, every package
pnpm quality:check        # oxlint + oxfmt + tsc
pnpm quality:fix
pnpm knip
pnpm --filter @stepradar/extension build   # then load apps/extension/dist unpacked in chrome://extensions
pnpm --filter @stepradar/mcp build         # then: claude plugin marketplace add ./ && claude plugin install stepradar@stepradar

# One package, one test
pnpm --filter @stepradar/convex exec vitest run src/core/match.test.ts -t "test name"
pnpm --filter @stepradar/convex codegen   # regenerate src/_generated after an API change
```

- Formatting is **oxfmt** and linting is **oxlint**. Never run prettier or eslint.
- Turbo tasks depend on `^build`.
- The studio app's `tsc:check` runs `gen:routes` first; `src/routeTree.gen.ts` is generated and gitignored.
- Providers run in the mode `PROVIDERS_MODE` names on the Convex deployment, `mock` or `real`; unset, every job and the studio's queries throw. In real mode the operator's Claude session answers the agents (`/stepradar:listen`) and the Chrome extension reads Reddit and searches X and LinkedIn; Stepradar holds no keys (ADR 0010). While either is away the work waits for it, never a fallback to mock (ADR 0002).

### Local backend notes

- **Schema change with old rows.** From `packages/convex`, run `npx convex run internal/seed:reset '{"confirm":"<sponsorName>"}'` while the old code is still pushed, then `pnpm backend:push` from the root, then `npx convex run internal/seed:run`. The root has no `seed:reset`; it refuses unless `confirm` names every workspace's sponsor. Account and reply ids change on every reset.
- **The backend bundles `packages/shared`.** After editing shared, run `pnpm backend:push` again. After a schema change, restart the studio: a running Vite can serve a stale shared module.
- **The local backend holds the operator's own workspace** (Formstep's real accounts and drafts), not only demo data. Never run `seed:reset` or `pnpm seed` on it unless asked; change a schema with optional fields or a one-off migration (`docs/plan.md`, slices 30, 32, 36). `pnpm dev` pushes every save that typechecks.
- **Docker down.** `open -a OrbStack`, wait for `docker info`, then `pnpm backend:up`.
- **Crons by hand.** `npx convex run internal/schedule:listen` queues every active account's sweep (on Reddit, asks the extension to read each subreddit); `internal/schedule:match` finds what was posted; `internal/schedule:pollComments` reads the comments under it on a forum; `internal/schedule:redditComments` asks the extension for the comments under the Reddit replies; `internal/backlinks:find` starts a backlink pass now (`internal/backlinks:weekly` only when one is due); `internal/prospects:find` starts a segment's prospect pass now (`internal/prospects:weekly` only when one is due); `internal/backlinkLive:checkAll` reads the contacted and live backlinks' pages that are due. Read tables with `npx convex data <table> --order desc --limit N --format jsonl`.
- **Refusals.** An error the operator should read is thrown with `refusal()` from `packages/convex/src/lib/errors.ts`, and the studio shows it through `errorMessage` in `apps/studio/src/lib/errors.ts`. A plain `Error` reaches the screen as raw "[CONVEX M(...)] Server Error" text.
- **How work is built.** In the main session, without Workflow runs, with `$cleanup` and the maintainability review after each change, at the operator's request.

## Branches

One branch, `main`. Commit there. CI (`.github/workflows/ci.yml`) checks every push. Stepradar runs on the operator's machine only and has no cloud deployment (ADR 0017).

## Architecture

- `apps/studio` — the operator app. Vite React SPA (TanStack Router, Tailwind v4, React Compiler), served by Vite on the operator's machine.
- `packages/convex` — backend, layered like Formstep: `core/` domain rules (replies, switchers, comments, match, requests, inbox, setup, memory), `private/` operator queries and mutations, `internal/` agent actions and job dispatch, `providers/` adapters with mock and real implementations, `crons.ts`.
- `packages/shared` — types and pure helpers used by the app and the backend (reply status machine, platform links, provider contracts).

`core/` holds the domain rules; handlers call into it. Statuses are discriminated unions. Tests run on Vitest; `packages/convex` uses `convex-test`.

## Conventions

- **React Compiler owns memoization.** `useMemo`, `useCallback`, and `React.memo` are lint errors outside tests; keep one only with a disable comment that says why.
- Code rules live in `.claude/skills/coding-rules/rules/`. Mechanical rules are oxlint errors (`.oxlintrc.json`, repo rules in `scripts/oxlint-plugin-studio.mjs`). High-impact ones: no silent fallbacks, one source of truth, early returns over `&&` chains, discriminated unions for state, types derived from schemas, no `any` or assertions outside boundaries.
- Commits follow `.claude/skills/commit/`: Conventional Commits with a product-language subject and a prose body. Stage explicit file paths only. Never `git stash`, `git reset --hard`, or `git checkout -- <path>`.
