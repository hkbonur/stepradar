# Stepradar

Stepradar finds people on Reddit and on product forums who may need your product: someone asking for a tool, weighing one, or stuck with a competitor. For each one, Claude drafts a reply in your account's voice, and a judge reads it before you do. You change what you like and post it from your own account. Stepradar never posts on its own.

It runs on your own computer. The thinking is done by your own Claude Code session, on your Claude subscription, and Reddit is read through a Chrome extension in your own signed-in Chrome, so Stepradar holds no keys and runs no server of its own.

## Get started

Install from a terminal, then follow the studio's setup to your first drafted reply.

### What you need

- A Mac or a Linux computer. Windows is untested.
- [Node 24](https://nodejs.org), the version in `.nvmrc` (`nvm install && nvm use` reads it), and [pnpm 11](https://pnpm.io/installation) (`corepack enable` gives you pnpm).
- [Claude Code](https://claude.com/claude-code), signed in with a Claude subscription. Every reply costs a few of its asks, and a daily limit per account keeps that small.
- [Google Chrome](https://www.google.com/chrome), signed in to Reddit as the account you reply from, and to X and LinkedIn if you listen there. Not needed if you only reply on forums.

### Install and run

In a terminal:

```bash
git clone https://github.com/hkbonur/stepradar.git
cd stepradar
pnpm install
pnpm stepradar
```

`pnpm stepradar` first checks what you need (Node against `.nvmrc`, pnpm, Claude Code, Chrome, and that port 3300 is free) and stops with what to do when something is missing. Then it makes a local database (no account needed), builds the Chrome extension and the Claude Code plugin, runs the backend and the studio, and prints the setup's six steps. Keep that terminal open: Ctrl+C stops Stepradar, and your data stays for next time. If the backend or the studio stops on its own, Stepradar stops too and says which one; run `pnpm stepradar` again.

### First run

Open http://localhost:3300 in Chrome. The studio opens on its setup, six steps, each checked as you go. You can leave and come back: it opens on the first step still to do.

1. **Connect Claude Code**: install the plugin once, in a terminal, with the two commands the studio shows with Copy (`claude plugin marketplace add <the folder Stepradar is in>`, then `claude plugin install stepradar@stepradar`). Start Claude Code (`claude`, in any folder; a session open since before the install needs `/reload-plugins`), run `/stepradar:listen` and leave it running. It turns green within a minute. That session does Stepradar's reading and writing; "Skip for now" goes on without it, and nothing is drafted until it listens.
2. **Your product**: its name, website and what it does in one sentence. Claude proposes its competitors and the words people use for what it does.
3. **Add the Chrome extension**: open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick `apps/extension/dist` (the studio shows the full path, with Copy). On the Stepradar card choose Details, then Extension options: the address is filled in already; paste the token the studio makes and press Save. It turns green within a minute. "I only use forums" goes on without it.
4. **Your account**: the Reddit, X, LinkedIn or forum account you reply from, and how it speaks. On Reddit, sign in to Reddit in Chrome as that account: Post to Reddit posts as whoever is signed in.
5. **Where to listen**: the subreddits, or the forum, where your customers ask.
6. **First listen**: press Listen now and watch it read and decide. It worked once a drafted reply waits in your inbox, usually within a few minutes; Open the draft takes you there. Most threads hold no customer, so one or two found is a good first listen, and none is common: Stepradar listens every hour by itself.

From then on, open the studio a few times a day. The inbox lists what waits on you: drafts to post or skip, comments on what you posted, and people stuck with a competitor. **Help** in the sidebar explains each part.

### When something is wrong

`pnpm stepradar` says what stopped it and what to do:

- **Node or pnpm too old**: `nvm install && nvm use` in the folder (it reads `.nvmrc`), and `corepack enable` for pnpm. A Node older than 22.6 fails before the check can run, with "bad option: --experimental-strip-types": update Node first.
- **Port 3300 taken**: Stepradar may already run in another terminal (open http://localhost:3300), or run it on another port with `PORT=3301 pnpm stepradar`.
- **Docker not running** (an install made with `pnpm backend:up`): open OrbStack or Docker Desktop, wait until `docker info` answers, then run `pnpm stepradar` again.

In the studio, the setup's checks say what to look at when one stays grey for a couple of minutes. After the setup, the top of the inbox says what only you can fix, with what to do: Claude Code not listening (run `/stepradar:listen`), the extension not connected (Settings), an account that listens nowhere (its page). An empty inbox says what Stepradar did and when it last looked.

To update: `git pull`, then `pnpm install` and `pnpm stepradar`. Then run `/reload-plugins` in Claude Code, and press the reload arrow on Stepradar's card in `chrome://extensions`, so both take the new build.

## For developers

To look around with demo data instead, run a Docker backend with mock providers, then seed it:

```bash
pnpm backend:up      # local Convex in docker, pushes the backend
pnpm seed            # on an empty backend: a Formstep workspace with two Reddit accounts and one on the n8n Community
pnpm dev             # the studio on http://localhost:3300, and the Convex watcher
```

The demo workspace is Formstep's (the product Stepradar was first built for): drafted replies, a comment waiting with its answer and a switcher. Mock providers generate threads, comments and drafts so the whole loop can be walked end to end. To start again on a backend that already holds a workspace, wipe it first from `packages/convex` with `npx convex run internal/seed:reset '{"confirm":"<your product name>"}'`, then `pnpm seed`.

### Layout

- `apps/studio` — the operator app (React, TanStack Router, Tailwind), served by Vite on the operator's machine
- `packages/convex` — the backend: accounts, replies, switchers, comments, the inbox, jobs, crons, providers
- `apps/extension` — the Chrome extension that reads Reddit and posts what the operator approved
- `apps/mcp` — the Claude Code plugin through which the operator's session answers for Stepradar and reads the inbox
- `packages/shared` — types and pure helpers shared by both

Read `CONTEXT.md` for the vocabulary, `PRODUCT.md` for what Stepradar is for, and `docs/plan.md` for the plan and where the build stands.
