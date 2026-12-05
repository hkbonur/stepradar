/**
 * One command for Stepradar on the operator's machine (ADR 0009, decision 1):
 * `pnpm stepradar`. It first checks what Stepradar needs (scripts/preflight.ts)
 * and stops with what to do when something is missing. On the first run it
 * makes a local Convex backend that needs no Convex account (anonymous mode)
 * and puts it in real mode; every run builds the extension and the Claude
 * Code plugin, runs the backend (pushing the functions as they change) and
 * the studio, and says what is left to do: the studio's setup, step by step,
 * as the README says it. An install made with `pnpm backend:up` (Docker)
 * keeps its backend: this starts its container and runs it. When the backend
 * or the studio stops on its own, so does the rest, with what stopped.
 *
 * Run through `node --experimental-strip-types`; no build step.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { Stop, checkDocker, checkNeeds, checkStudioPort } from './preflight.ts'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const convexRoot = path.join(repoRoot, 'packages', 'convex')
const envLocal = path.join(convexRoot, '.env.local')
const composeFile = path.join(repoRoot, 'docker-compose.yml')
/** Where the studio runs; PORT moves it, as it does for `pnpm dev` (apps/studio/vite.config.ts). */
const STUDIO_PORT = Number(process.env.PORT ?? 3300)
/** A Convex backend that needs no account (the CLI's anonymous mode), for an install that has none. */
const ANONYMOUS = { CONVEX_AGENT_MODE: 'anonymous' }

function readEnvLocal(): Record<string, string> {
  if (!fs.existsSync(envLocal)) return {}
  const out: Record<string, string> = {}
  for (const line of fs.readFileSync(envLocal, 'utf8').split(/\r?\n/)) {
    const index = line.indexOf('=')
    if (index === -1 || line.startsWith('#')) continue
    out[line.slice(0, index).trim()] = line
      .slice(index + 1)
      .replace(/\s+#.*$/, '')
      .trim()
  }
  return out
}

interface RunOptions {
  cwd?: string
  env?: Record<string, string>
  /** What to try when the command fails, said under its own lines. */
  hint?: string
}

/**
 * Runs a command to its end, quietly, and returns what it printed: a build's
 * or the Convex CLI's own lines mean nothing to the operator, so they are
 * shown only when the command fails, with what failed and what to try.
 */
function run(title: string, command: string, args: string[], options: RunOptions = {}): string {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    // A prompt still reads the operator's keys; a long build's output still fits.
    stdio: ['inherit', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status === 0) return result.stdout
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')
  const why = result.error === undefined ? `exited ${result.status}` : result.error.message
  const hint = options.hint === undefined ? '' : `\n  ${options.hint}`
  throw new Stop(`${title} failed: ${command} ${args.join(' ')} ${why}. Its lines above say why.${hint}`)
}

/** One step of the run, said as it starts. */
function step(title: string, command: string, args: string[], options: RunOptions = {}): void {
  console.log(`\n▸ ${title}`)
  run(title, command, args, options)
}

/**
 * The running Convex CLI's lines that say nothing to the operator: its beta
 * notice, update offers, the dashboard it has none of, where to write
 * functions. Each matches its whole known line, so an error that names the
 * dashboard still shows, and so does "functions ready".
 */
const CONVEX_NOISE = [
  /^CONVEX_AGENT_MODE=anonymous mode is in beta/,
  /^A minor update is available for Convex/,
  /^Changelog: https:\/\/github\.com\/get-convex/,
  /^View the Convex dashboard at null$/,
  /^Write your Convex functions in /,
  /^Give us feedback at https:\/\/convex\.dev/,
  /^▌ Developing against deployment:$/,
  /^▌ \[Local\] Port \d+ • No Convex account/,
  /^▌ └─ http:\/\/127\.0\.0\.1:\d+$/,
  /^Convex AI files are not installed/,
  /^- Preparing Convex functions\.\.\.$/,
  /^$/,
]

/** A line without its terminal colours, to match against CONVEX_NOISE. */
function plain(line: string): string {
  // oxlint-disable-next-line no-control-regex -- the escape character is what a colour code starts with.
  return line.replace(/\u001b\[[0-9;]*m/g, '')
}

/** Whether anything answers at `url`, whatever it says. */
async function answers(url: string): Promise<boolean> {
  try {
    await fetch(url)
    return true
  } catch {
    return false
  }
}

/** Waits until `url` answers; past `timeoutMs`, stops with `look`, where to see why. */
async function waitForHttp(url: string, look: string, timeoutMs = 120_000): Promise<void> {
  for (const until = Date.now() + timeoutMs; Date.now() < until; await new Promise((resolve) => setTimeout(resolve, 500))) {
    if (await answers(url)) return
  }
  throw new Stop(`Nothing answered at ${url} within ${Math.round(timeoutMs / 1000)} seconds. ${look}`)
}

const children: ChildProcess[] = []
/** Set once Stepradar stops on purpose, so a child that ends then is no surprise. */
let stopping = false

function stopAll(code: number): never {
  stopping = true
  for (const child of children) child.kill()
  process.exit(code)
}

/**
 * Runs a command for as long as Stepradar runs, as `name`; with `noise`, the
 * lines it matches are left out of the terminal. Should it end on its own,
 * Stepradar says what ended and stops the rest: a studio without its backend
 * only waits.
 */
function keep(
  name: string,
  command: string,
  args: string[],
  options: { cwd: string; env?: Record<string, string>; noise?: readonly RegExp[] }
) {
  const noise = options.noise
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdio: noise === undefined ? 'inherit' : ['inherit', 'pipe', 'pipe'],
  })
  if (noise !== undefined) {
    for (const [stream, out] of [
      [child.stdout, process.stdout],
      [child.stderr, process.stderr],
    ] as const) {
      if (stream === null) continue
      readline.createInterface({ input: stream }).on('line', (line) => {
        if (!noise.some((pattern) => pattern.test(plain(line).trim()))) out.write(`${line}\n`)
      })
    }
  }
  child.on('exit', (code, signal) => {
    if (stopping) return
    const how = signal === null ? `exited ${code}` : `was stopped (${signal})`
    console.error(`\n✗ ${name} ${how}, so Stepradar stopped. Its lines above say why; then run \`pnpm stepradar\` again.`)
    stopAll(1)
  })
  children.push(child)
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => stopAll(0))

/** The deployment's PROVIDERS_MODE, or null while it is unset, which reads the mock (ADR 0002). */
function providersMode(env: Record<string, string>): string | null {
  const listed = run('Reading the backend’s settings', 'pnpm', ['exec', 'convex', 'env', 'list'], { cwd: convexRoot, env })
  const line = listed.split(/\r?\n/).find((entry) => entry.startsWith('PROVIDERS_MODE='))
  return line === undefined ? null : line.slice('PROVIDERS_MODE='.length).trim()
}

/** The plugin's install commands, as the studio's Connect Claude Code step shows them (apps/studio/src/lib/plugin-install.ts). */
function pluginCommands(): string[] {
  const folder = /^[\w./~-]+$/.test(repoRoot) ? repoRoot : `'${repoRoot.replaceAll("'", `'\\''`)}'`
  return [`claude plugin marketplace add ${folder}`, 'claude plugin install stepradar@stepradar']
}

/** What is left to do once everything runs: the studio's setup, step by step, as the README says it. */
function nextSteps(studio: string, mode: string | null): string {
  const indent = '\n                                 '
  const mock =
    mode === 'real'
      ? ''
      : `
! This backend reads mock data: its threads and drafts are made up (\`pnpm backend:up\` sets it up for the demo).
  To read real platforms: pnpm --filter @stepradar/convex exec convex env set PROVIDERS_MODE real
`
  return `
✓ Stepradar runs at ${studio}. Keep this terminal open: Ctrl+C stops Stepradar, and your data stays.
${mock}
Next, open ${studio} in Chrome. Its setup has six steps, each checked as you go:

  1. Connect Claude Code       Install the plugin once, in a terminal:${indent}${pluginCommands().join(indent)}
                               then start Claude Code, run /stepradar:listen and leave it running.
  2. Your product              Its name, website and what it does, in one sentence.
  3. Add the Chrome extension  Load ${path.join(repoRoot, 'apps', 'extension', 'dist')} unpacked, then paste a token.
  4. Your account              The account you reply from, and how it speaks.
  5. Where to listen           The subreddits, or the forum, where your customers ask.
  6. First listen              It worked once a drafted reply waits in your inbox.

After an update (pull, pnpm install, pnpm stepradar): run /reload-plugins in Claude Code, and press the reload arrow
on Stepradar's card in chrome://extensions, so both take the new build.
`
}

/**
 * Where the backend answers, from packages/convex/.env.local: its functions
 * (the studio and the plugin call them) and its HTTP routes (the extension
 * calls them). A Docker install names its backend in CONVEX_SELF_HOSTED_URL
 * and its routes in VITE_CONVEX_SITE_URL, both written by `pnpm backend:up`;
 * the Convex CLI's anonymous mode writes VITE_CONVEX_URL and
 * VITE_CONVEX_SITE_URL. One missing stops the run with how to write it,
 * rather than a guessed port.
 */
function backendUrls(env: Record<string, string>, docker: boolean): { convexUrl: string; site: string } {
  const convexUrl = docker ? env.CONVEX_SELF_HOSTED_URL : env.VITE_CONVEX_URL
  const site = env.VITE_CONVEX_SITE_URL
  if (!convexUrl) throw missingUrl(docker ? 'CONVEX_SELF_HOSTED_URL' : 'VITE_CONVEX_URL', docker)
  if (!site) throw missingUrl('VITE_CONVEX_SITE_URL', docker)
  return { convexUrl, site }
}

/** The stop for a backend address .env.local lacks, with how to write it. */
function missingUrl(name: string, docker: boolean): Stop {
  const fix = docker
    ? 'Run `pnpm backend:up` once: it writes it and keeps your data. Then run `pnpm stepradar` again.'
    : 'The Convex CLI writes it as it makes the local backend. Add it by hand (on its default ports, VITE_CONVEX_URL=http://127.0.0.1:3210 and VITE_CONVEX_SITE_URL=http://127.0.0.1:3211), then run `pnpm stepradar` again.'
  return new Stop(`packages/convex/.env.local names no ${name}, so Stepradar does not know where its backend answers.\n  ${fix}`)
}

async function main(): Promise<void> {
  checkNeeds()
  await checkStudioPort(STUDIO_PORT)
  const fresh = !fs.existsSync(envLocal)
  if (fresh)
    step('Making a local backend (no Convex account needed)', 'pnpm', ['exec', 'convex', 'dev', '--once', '--typecheck', 'disable'], {
      cwd: convexRoot,
      env: ANONYMOUS,
    })
  const env = readEnvLocal()
  // `pnpm backend:up` writes a self-hosted backend's address and key; the CLI's anonymous mode writes neither.
  const docker = env.CONVEX_SELF_HOSTED_URL !== undefined
  const convexEnv = docker ? {} : ANONYMOUS
  const { convexUrl, site } = backendUrls(env, docker)
  if (docker) {
    checkDocker()
    step('Starting the backend in Docker', 'docker', ['compose', '-f', composeFile, 'up', '-d'], {
      hint: 'A port already allocated means another app holds 3220 or 3221: `lsof -i :3220` names it.',
    })
    await waitForHttp(`${convexUrl}/version`, 'Read the backend’s own lines with `docker compose logs convex-backend`.', 60_000)
  } else if (!fresh && (await answers(`${convexUrl}/version`))) {
    // The CLI runs an anonymous backend itself, and moves to other ports past one that answers, which would leave the
    // addresses read above stale: one that answers belongs to another run. On a first run the CLI's own --once backend
    // may still be stopping, and the CLI waits for it itself.
    throw new Stop(
      [
        `A backend already answers at ${convexUrl}: Stepradar may already run in another terminal (\`pnpm stepradar\` or \`pnpm dev\`).`,
        '  Stop it there with Ctrl+C, then run `pnpm stepradar` again.',
        `  To see what holds the port: lsof -i :${new URL(convexUrl).port}`,
      ].join('\n')
    )
  }
  step('Building the Chrome extension', 'pnpm', ['--filter', '@stepradar/extension', 'build'], { env: { VITE_STEPRADAR_SITE_URL: site } })
  // The plugin reads where the backend answers from this file, in the plugin's folder.
  fs.writeFileSync(path.join(repoRoot, 'apps', 'mcp', 'plugin', 'stepradar.json'), `${JSON.stringify({ convexUrl }, null, 2)}\n`)
  step('Building the Claude Code plugin', 'pnpm', ['--filter', '@stepradar/mcp', 'build'])

  console.log('\n▸ Running the backend')
  keep('The backend (convex dev)', 'pnpm', ['exec', 'convex', 'dev', '--typecheck', 'disable', '--tail-logs', 'disable'], {
    cwd: convexRoot,
    env: convexEnv,
    noise: CONVEX_NOISE,
  })
  await waitForHttp(`${convexUrl}/version`, 'The backend’s lines above say why.')
  // Unset, the backend reads the mock and its drafts land in the operator's workspace: a first run stopped before it set
  // real mode is set now. `pnpm backend:up` sets mock on purpose, for the demo, and that stays.
  let mode = providersMode(convexEnv)
  if (mode === null) {
    step('Reading real platforms, not mock data', 'pnpm', ['exec', 'convex', 'env', 'set', 'PROVIDERS_MODE', 'real'], {
      cwd: convexRoot,
      env: convexEnv,
    })
    mode = 'real'
  }

  console.log('\n▸ Running the studio')
  // The studio is told where the backend answers, over any apps/studio/.env.local; it knows the folder it runs from
  // itself (apps/studio/vite.config.ts). On the port checked above or not at all, since the next steps name it.
  keep('The studio (vite)', 'pnpm', ['exec', 'vite', '--port', String(STUDIO_PORT), '--strictPort'], {
    cwd: path.join(repoRoot, 'apps', 'studio'),
    env: { VITE_CONVEX_URL: convexUrl },
  })
  const studio = `http://localhost:${STUDIO_PORT}`
  await waitForHttp(studio, 'The studio’s lines above say why.', 60_000)
  console.log(nextSteps(studio, mode))
}

main().catch((error: unknown) => {
  console.error(error instanceof Stop ? `\n✗ ${error.message}` : error)
  stopAll(1)
})
