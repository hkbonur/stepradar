/**
 * One command for Stepradar on the operator's machine (ADR 0009, decision 1):
 * `pnpm stepradar`. On the first run it makes a local Convex backend that
 * needs no Convex account (anonymous mode) and puts it in real mode; every
 * run builds the extension and the Claude Code plugin, runs the backend
 * (pushing the functions as they change) and the studio, and says what is
 * left to do by hand. An install made with `pnpm backend:up` (Docker) keeps
 * its backend; this only runs it.
 *
 * Run through `node --experimental-strip-types`; no build step.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const convexRoot = path.join(repoRoot, 'packages', 'convex')
const envLocal = path.join(convexRoot, '.env.local')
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

/**
 * Runs a command to its end, quietly: a build's or the Convex CLI's own lines
 * mean nothing to the operator, so they are shown only when the command fails,
 * with what failed.
 */
function step(title: string, command: string, args: string[], options: { cwd?: string; env?: Record<string, string> } = {}): void {
  console.log(`\n▸ ${title}`)
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? repoRoot,
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    // A prompt still reads the operator's keys; a long build's output still fits.
    stdio: ['inherit', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  })
  if (result.status === 0) return
  process.stdout.write(result.stdout ?? '')
  process.stderr.write(result.stderr ?? '')
  const why = result.error === undefined ? `exited ${result.status}` : result.error.message
  throw new Error(`${title} failed: ${command} ${args.join(' ')} ${why}`)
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

/** The deployment's PROVIDERS_MODE, or null while it is unset, which reads the mock (ADR 0002). */
function providersMode(env: Record<string, string>): string | null {
  const result = spawnSync('pnpm', ['exec', 'convex', 'env', 'list'], {
    cwd: convexRoot,
    env: { ...process.env, ...env },
    encoding: 'utf8',
  })
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '')
    throw new Error(`Reading the backend's settings failed: pnpm exec convex env list exited ${result.status}`)
  }
  const line = result.stdout.split(/\r?\n/).find((entry) => entry.startsWith('PROVIDERS_MODE='))
  return line === undefined ? null : line.slice('PROVIDERS_MODE='.length).trim()
}

async function waitForHttp(url: string, timeoutMs = 120_000): Promise<void> {
  for (const until = Date.now() + timeoutMs; Date.now() < until; await new Promise((resolve) => setTimeout(resolve, 500))) {
    try {
      await fetch(url)
      return
    } catch {
      // Not up yet.
    }
  }
  throw new Error(`Timed out waiting for ${url}.`)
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

/**
 * What Stepradar needs on this machine, each checked before anything runs
 * and said in one line with where to get it. Node and pnpm stop the install;
 * Claude Code and Chrome only warn, since the studio runs without them and
 * says what waits (a forum-only operator never needs Chrome).
 */
interface Need {
  name: string
  found: () => Found
  required: boolean
  why: string
  get: string
}

/** What a check saw: there (with its version when it has one to show), missing (with an older version when one is there), or not checkable here. */
type Found = { kind: 'found'; version: string | null } | { kind: 'missing'; version: string | null } | { kind: 'unchecked' }

/**
 * The version a command prints, or null when it is not on the PATH, fails or
 * hangs. On Windows pnpm and claude are .cmd scripts, which only a shell runs.
 */
function versionOf(command: string): string | null {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 5000, shell: process.platform === 'win32' })
  if (result.error !== undefined || result.status !== 0) return null
  return result.stdout.trim().split(/\s+/)[0] ?? null
}

function major(version: string): number {
  return Number(version.replace(/^v/, '').split('.')[0])
}

/** A tool at `least` a major version: found, missing, or missing with the older version that is there. */
function atLeast(version: string | null, least: number): Found {
  if (version !== null && major(version) >= least) return { kind: 'found', version }
  return { kind: 'missing', version }
}

/** Chrome where macOS and Linux install it; another system is not checked. */
function chromeFound(): Found {
  if (process.platform === 'darwin') {
    const home = process.env.HOME
    const apps = home === undefined ? ['/Applications'] : ['/Applications', path.join(home, 'Applications')]
    const there = apps.some((folder) => fs.existsSync(path.join(folder, 'Google Chrome.app')))
    return there ? { kind: 'found', version: null } : { kind: 'missing', version: null }
  }
  if (process.platform === 'linux') {
    const there = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].some((name) => versionOf(name) !== null)
    return there ? { kind: 'found', version: null } : { kind: 'missing', version: null }
  }
  return { kind: 'unchecked' }
}

const NEEDS: Need[] = [
  {
    name: 'Node 24',
    found: () => atLeast(process.versions.node, 24),
    required: true,
    why: 'Stepradar runs on Node 24.',
    get: 'https://nodejs.org (or `nvm use`, which reads .nvmrc)',
  },
  {
    name: 'pnpm 11',
    found: () => atLeast(versionOf('pnpm'), 11),
    required: true,
    why: 'Stepradar installs and runs with pnpm 11.',
    get: 'https://pnpm.io/installation (or `corepack enable`)',
  },
  {
    name: 'Claude Code',
    found: () => {
      const version = versionOf('claude')
      return version === null ? { kind: 'missing', version: null } : { kind: 'found', version }
    },
    required: false,
    why: 'Stepradar thinks with your own Claude Code session: nothing is judged or drafted until it listens.',
    get: 'https://claude.com/claude-code',
  },
  {
    name: 'Google Chrome',
    found: chromeFound,
    required: false,
    why: 'Stepradar reads and posts on Reddit through its extension in your Chrome. Skip it if you only use forums.',
    get: 'https://www.google.com/chrome',
  },
]

/** Says what is there and what is missing; stops the install when something it cannot run without is missing. */
function checkNeeds(): void {
  console.log('\n▸ Checking what Stepradar needs')
  let stop = false
  for (const need of NEEDS) {
    const found = need.found()
    if (found.kind === 'found') {
      console.log(`  ✓ ${need.name}${found.version === null ? '' : ` (${found.version})`}`)
      continue
    }
    if (found.kind === 'unchecked') {
      console.log(`  ? ${need.name}: not checked on this system. ${need.why}`)
      continue
    }
    const older = found.version === null ? 'is missing' : `is needed; ${found.version} is installed`
    console.log(`  ${need.required ? '✗' : '!'} ${need.name} ${older}. ${need.why}\n    Get it: ${need.get}`)
    if (need.required) stop = true
  }
  if (stop) throw new Error('\nInstall what is marked ✗ above, then run `pnpm stepradar` again.')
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
  if (convexUrl !== undefined && convexUrl !== '' && site !== undefined && site !== '') return { convexUrl, site }
  const missing = docker ? 'VITE_CONVEX_SITE_URL' : 'VITE_CONVEX_URL or VITE_CONVEX_SITE_URL'
  const fix = docker
    ? 'Run `pnpm backend:up` once: it writes it and keeps your data. Then run `pnpm stepradar` again.'
    : 'The Convex CLI writes both as it makes the local backend. Add them by hand (on its default ports, VITE_CONVEX_URL=http://127.0.0.1:3210 and VITE_CONVEX_SITE_URL=http://127.0.0.1:3211), then run `pnpm stepradar` again.'
  throw new Error(`packages/convex/.env.local names no ${missing}, so Stepradar does not know where its backend answers.\n  ${fix}`)
}

async function main(): Promise<void> {
  checkNeeds()
  const fresh = !fs.existsSync(envLocal)
  if (fresh)
    step('Making a local backend (no Convex account needed)', 'pnpm', ['exec', 'convex', 'dev', '--once', '--typecheck', 'disable'], {
      cwd: convexRoot,
      env: ANONYMOUS,
    })
  const env = readEnvLocal()
  const anonymous = env.CONVEX_DEPLOYMENT?.startsWith('anonymous:') === true
  const { convexUrl, site } = backendUrls(env, env.CONVEX_SELF_HOSTED_URL !== undefined)
  step('Building the Chrome extension', 'pnpm', ['--filter', '@stepradar/extension', 'build'], { env: { VITE_STEPRADAR_SITE_URL: site } })
  // The plugin reads where the backend answers from this file, copied with it when it is installed.
  fs.writeFileSync(path.join(repoRoot, 'apps', 'mcp', 'plugin', 'stepradar.json'), `${JSON.stringify({ convexUrl }, null, 2)}\n`)
  step('Building the Claude Code plugin', 'pnpm', ['--filter', '@stepradar/mcp', 'build'])

  console.log('\n▸ Running the backend')
  keep('The backend (convex dev)', 'pnpm', ['exec', 'convex', 'dev', '--typecheck', 'disable', '--tail-logs', 'disable'], {
    cwd: convexRoot,
    env: anonymous ? ANONYMOUS : {},
    noise: CONVEX_NOISE,
  })
  await waitForHttp(`${convexUrl}/version`)
  // Unset, the backend reads the mock and its drafts land in the operator's workspace: a first run stopped before it set
  // real mode is set now. `pnpm backend:up` sets mock on purpose, for the demo, and that stays.
  if (providersMode(anonymous ? ANONYMOUS : {}) === null)
    step('Reading real platforms, not mock data', 'pnpm', ['exec', 'convex', 'env', 'set', 'PROVIDERS_MODE', 'real'], {
      cwd: convexRoot,
      env: anonymous ? ANONYMOUS : {},
    })

  console.log('\n▸ Running the studio')
  // The studio is told where the backend answers, over any apps/studio/.env.local; it knows the folder it runs from
  // itself (apps/studio/vite.config.ts).
  keep('The studio (vite)', 'pnpm', ['exec', 'vite', '--port', String(STUDIO_PORT)], {
    cwd: path.join(repoRoot, 'apps', 'studio'),
    env: { VITE_CONVEX_URL: convexUrl },
  })

  console.log(`
Stepradar runs at http://localhost:${STUDIO_PORT}. Ctrl+C stops it; your data stays.

Open it in Chrome: the setup walks you through the rest, Claude Code's plugin and the Chrome
extension among it, with each command and folder to copy.

After an update (git pull, pnpm install, pnpm stepradar), run in a terminal:
  claude plugin update stepradar@stepradar
so Claude Code takes the new plugin.
`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  stopAll(1)
})
