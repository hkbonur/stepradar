# Stepradar

Signals and drafts for the operator's product on Reddit and product forums. For each of the operator's own accounts it finds the threads where someone may need the product and the people stuck with a competitor, drafts a reply a judge has read in the account's tone, and waits in an inbox. On Reddit, Stepradar's Chrome extension posts a reply the operator approved with Post to Reddit; on a forum the operator posts by hand. Stepradar then finds what went out, drafts an answer to each comment under it, and lists what waits. It posts nothing on its own.

## Run it locally

Needs Node 24 (`.nvmrc`), pnpm 11, Chrome and Claude Code.

```bash
pnpm install
pnpm stepradar       # a local backend in real mode, the extension and the plugin built, the studio on http://localhost:3300
```

The first visit opens the setup, a step at a time: the product your accounts promote, Claude Code with Stepradar's plugin (`/stepradar:listen`), the Chrome extension (skip it if you only use forums), your account, where it listens, and a first listen. Each step checks itself, and a setup left halfway resumes where it stopped.

Stepradar thinks with your own Claude session and reads Reddit through the extension in your signed-in Chrome, so it holds no keys. While either is away, the work waits for it, never served from a mock.

To look around with demo data instead, run a Docker backend with mock providers, then seed it:

```bash
pnpm backend:up      # local Convex in docker, pushes the backend
pnpm seed            # on an empty backend: a Formstep workspace with two Reddit accounts and one on the n8n Community
pnpm dev             # the studio on http://localhost:3300, and the Convex watcher
```

The demo workspace is Formstep's (the product Stepradar was first built for): drafted replies, a comment waiting with its answer and a switcher. Mock providers generate threads, comments and drafts so the whole loop can be walked end to end. `pnpm seed:fresh` wipes the backend first.

## Layout

- `apps/studio` — the operator app (React, TanStack Router, Tailwind), served as static assets by Cloudflare
- `packages/convex` — the backend: accounts, replies, switchers, comments, the inbox, jobs, crons, providers
- `apps/extension` — the Chrome extension that reads Reddit and posts what the operator approved
- `apps/mcp` — the Claude Code plugin through which the operator's session answers for Stepradar and reads the inbox
- `packages/shared` — types and pure helpers shared by both

Read `CONTEXT.md` for the vocabulary, `PRODUCT.md` for what Stepradar is for, and `docs/plan.md` for the plan and where the build stands.
