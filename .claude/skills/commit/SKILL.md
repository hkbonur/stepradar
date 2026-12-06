---
name: commit
description: Explicit-only workflow for committing staged or working-tree changes in this repository's commit style (Conventional Commits with a product-language subject and a prose body). Invoke only as `/commit` or `$commit`; do not trigger from ordinary implementation, review, or other workflows unless they explicitly ask for it.
---

# /commit

Commit the current changes the way this repository's history reads. If the user passed an argument, treat it as a hint: an issue number, a scope, a split instruction, or the intent to describe.

## Step 1 — Inspect

Run in parallel:

- `git status --short`
- `git diff --staged` and `git diff` (read the real change, not just file names)
- `git log --no-merges -15 --format='%s'` to match nearby scopes and issue numbers

Rules:

- Commit to `main`, the one branch (see CLAUDE.md, Branches). Never create any other branch.
- Never `git stash`, `git reset --hard`, or `git checkout -- <path>`: other agents share this working tree.
- Stage explicit file paths only. Never `git add .`, `git add -A`, or `git add <directory>`.
- Leave unrelated changes (other agents' work, deleted plan docs, lockfile noise) unstaged unless the user says otherwise. Mention what was left out.
- If changes span unrelated intents, split them into separate commits, one intent each. Ask only when the split is genuinely ambiguous.
- Do not commit files that look like secrets (`.env*`, keys, tokens).

## Step 2 — Subject line

Format: `type(scope): subject` or `type(scope): subject (#N)`.

**Types** (by frequency in history): `feat`, `fix`, `docs`, `refactor`, `chore`, `polish`, `test`, `style`, `perf`.

- `feat` — new behavior a user or API caller can see.
- `fix` — wrong behavior made right, including UI polish that corrects something off.
- `refactor` — same behavior, better structure (review follow-ups, simplification).
- `polish` — small UX refinements of a feature in progress (focus states, copy, thumbnails).
- `docs` — `docs(setup)`, `docs(backlinks)`, `docs(studio)`, or bare `docs:` for cross-cutting references (CLAUDE.md, CONTEXT.md, an ADR).
- `style` — formatter-only changes (`style(convex,shared): format the request files with the package config`).
- `test` — test-only changes. `chore` — generated files, deps, tooling, seed data (`chore(ci): check every push and pull request`).

**Scope**: product area or package, lowercase kebab-case: `replies`, `listening`, `signals`, `inbox`, `accounts`, `backlinks`, `prospects`, `passes`, `forums`, `setup`, `install`, `settings`, `studio`, `ui`, `extension`, `mcp`, `convex`, `shared`, `llm`, `seed`, `upkeep`, `ci`. Reuse a scope already in `git log` before inventing one. Two areas: `fix(mcp,convex): ...`. Omit the scope only for truly cross-cutting changes.

**Subject**:

- Lowercase first word, imperative verb, no trailing period.
- Describe the behavior in product language, from the user's point of view, not the code mechanics. Plain verbs: add, drop, keep, show, hide, let, give, name, open, strip, stop, take, send, offer.
- Aim for ~60 characters; hard cap 72 before the issue suffix.
- A comma or "and" may join two closely related effects; an em dash may introduce a short list.
- Append `(#N)` when the work belongs to a GitHub issue (from the argument, the branch of work, or recent commits in the same series).

Good, from history:

```
fix(accounts): show the delete account confirm under the More menu
feat(listening): answer the Reddit threads that rank on Google
feat(prospects): show prospects on a page of their own and in the inbox
fix(seed): wipe a backend only when the reset names its product
refactor(passes): read both Google passes through one view
polish(inbox): keep the tone picker on one line on a phone
test(convex): type the session tests' action context in one place
```

Bad: `fix: bug`, `feat(prospects): Added new SegmentResearch module.`, `update files`, `WIP`.

## Step 3 — Body

Skip the body only for self-explanatory one-liners (formatting, regenerated files, tiny copy fixes). Otherwise:

- Blank line after the subject, wrap at ~72 columns.
- Plain prose paragraphs. Open with the problem or the reason ("A page judged at 0.55 read as fit 0.6 beside a bar of 0.6."), then what changed and how it behaves now.
- Name concrete identifiers exactly as they appear in code and API, as plain text without backticks (model_wait, readInBatches, segmentProposals, PROVIDERS_MODE, ?kind=<name>).
- Mention follow-on effects briefly: "CONTEXT.md and DESIGN.md follow.", "Also from the real pass: ...".
- For commits touching several independent areas, use `- Area: what changed.` bullets after a one-paragraph summary, and state verification results when relevant ("Full suite: 566 passed.").
- No marketing tone, no file-by-file changelog, no restating the diff line by line.
- **Never** add `Co-Authored-By`, `Claude-Session`, "Generated with", or any attribution trailer.

## Step 4 — Commit

- Pass the message with a heredoc so wrapping survives:

  ```bash
  git commit -F - <<'EOF'
  type(scope): subject

  Body paragraph.
  EOF
  ```

- If a pre-commit hook fails, fix the cause, re-stage, and create a new commit. Never `--no-verify`, never `--amend` unless the user asks.
- Do not push unless the user asks. A push goes to `origin main`; CI checks every push.

## Step 5 — Report

One line per commit: short hash and subject. Then list anything left uncommitted and why.
