# Stepradar

Stepradar finds people on Reddit and on product forums who may need your product: someone asking for a tool, weighing one, or stuck with a competitor. For each one, Claude drafts a reply in your account's voice, and a judge reads it before you do. You change what you like and post it from your own account. Stepradar never posts on its own.

It runs on your own computer. The thinking is done by your own Claude Code session, on your Claude subscription, and Reddit is read through a Chrome extension in your own signed-in Chrome, so Stepradar holds no keys and runs no server of its own.

## Get started

### What you need

- A Mac or a Linux computer. Windows is untested.
- [Node 24](https://nodejs.org) and [pnpm 11](https://pnpm.io/installation) (`corepack enable` gives you pnpm).
- [Claude Code](https://claude.com/claude-code), signed in with a Claude subscription. Every reply costs a few of its asks, and a daily limit per account keeps that small.
- [Google Chrome](https://www.google.com/chrome), signed in to Reddit as the account you reply from. Not needed if you only reply on forums.

### Install and run

In a terminal:

```bash
git clone https://github.com/hkbonur/stepradar.git
cd stepradar
pnpm install
pnpm stepradar
```

`pnpm stepradar` first checks what you need and says what is missing and where to get it. Then it makes a local database (no account needed), builds the Chrome extension and the Claude Code plugin, and runs the studio at http://localhost:3300: open it in Chrome. Leave it running; Ctrl+C stops it, and your data stays for next time.

### First run

The studio opens on a setup, one step at a time, each checked as you go:

1. **Claude Code**: copy two commands into a terminal to install the plugin, then run `/stepradar:listen` in Claude Code and leave it running. That session does Stepradar's reading and writing.
2. **Your product**: its name, website and what it does in one sentence. Claude proposes its competitors and the words people use for what it does.
3. **The Chrome extension**: load it in `chrome://extensions` (the studio shows the folder to pick, with Copy) and paste the token the studio gives you into its options; the address is filled in already.
4. **Your account**: the Reddit or forum account you reply from, and how it speaks.
5. **Where it listens**: the subreddits, or the forum, where your customers ask.
6. **A first listen**: watch it read and decide, then land in your inbox.

From then on, open the studio a few times a day. The inbox lists what waits on you: drafts to post or skip, comments on what you posted, and people stuck with a competitor. **How it works** in the sidebar explains each part.

### When something is wrong

The top of the inbox says what only you can fix, with what to do: Claude Code not listening (run `/stepradar:listen`), the extension not connected (Settings), an account that listens nowhere (its page). An empty inbox says what Stepradar did and when it last looked.

To update: `git pull`, then `pnpm install` and `pnpm stepradar`. After an update, run `claude plugin update stepradar@stepradar` so Claude Code takes the new plugin.

## For developers

To look around with demo data instead, run a Docker backend with mock providers, then seed it:

```bash
pnpm backend:up      # local Convex in docker, pushes the backend
pnpm seed            # on an empty backend: a Formstep workspace with two Reddit accounts and one on the n8n Community
pnpm dev             # the studio on http://localhost:3300, and the Convex watcher
```

The demo workspace is Formstep's (the product Stepradar was first built for): drafted replies, a comment waiting with its answer and a switcher. Mock providers generate threads, comments and drafts so the whole loop can be walked end to end. `pnpm seed:fresh` wipes the backend first.

### Layout

- `apps/studio` — the operator app (React, TanStack Router, Tailwind), served as static assets by Cloudflare
- `packages/convex` — the backend: accounts, replies, switchers, comments, the inbox, jobs, crons, providers
- `apps/extension` — the Chrome extension that reads Reddit and posts what the operator approved
- `apps/mcp` — the Claude Code plugin through which the operator's session answers for Stepradar and reads the inbox
- `packages/shared` — types and pure helpers shared by both

Read `CONTEXT.md` for the vocabulary, `PRODUCT.md` for what Stepradar is for, and `docs/plan.md` for the plan and where the build stands.
