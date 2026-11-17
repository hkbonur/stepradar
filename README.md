# Stepradar

Signals and drafts for the operator's product on Reddit, Hacker News and product forums. For each of the operator's own accounts it finds the threads where someone may need the product and the people stuck with a competitor, drafts a reply a judge has read in the account's voice, and waits: the operator posts by hand. Stepradar then finds what went out, drafts an answer to each comment under it, and says what waits. It never posts.

## Run it locally

Needs Docker, Node 24 (`.nvmrc`) and pnpm 11.

```bash
pnpm install
pnpm backend:up      # local Convex in docker, pushes the backend
pnpm dev             # the studio on http://localhost:3300, and the Convex watcher
```

The first visit opens the setup: name the product your accounts promote and say in one sentence what it does, paste your Anthropic key (or add it later), then add one to five of your own accounts.

To look around with demo data instead, run `pnpm seed` on an empty backend: it builds a workspace for Formstep (the product Stepradar was first built for) with two accounts on X and one on the n8n Community, their drafted replies, a comment waiting with its answer and a switcher. `pnpm seed:fresh` wipes the backend first.

Everything runs with mock providers by default: threads, comments and drafts are generated so the whole loop can be walked end to end. To switch, add your keys in the studio (the setup asks for the Anthropic key; the Providers page takes it and the Reddit app's keys any time), then set `PROVIDERS_MODE=real` on the deployment from `packages/convex`:

```bash
pnpm exec convex env set PROVIDERS_MODE real
```

A missing key is refused by name, never served from a mock. Hacker News and Discourse forums need no key.

## Layout

- `apps/studio` — the operator app (React, TanStack Router, Tailwind), served as static assets by Cloudflare
- `packages/convex` — the backend: accounts, replies, switchers, comments, notifications, jobs, crons, providers
- `packages/shared` — types and pure helpers shared by both

Read `CONTEXT.md` for the vocabulary, `PRODUCT.md` for what Stepradar is for, and `docs/plan.md` for the plan and where the build stands.
