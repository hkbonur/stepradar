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

/** Runs a command to its end, or stops the install with what failed. */
function step(title: string, command: string, args: string[], options: { cwd?: string; env?: Record<string, string> } = {}): void {
  console.log(`\n▸ ${title}`)
  const result = spawnSync(command, args, { cwd: options.cwd ?? repoRoot, env: { ...process.env, ...options.env }, stdio: 'inherit' })
  if (result.status !== 0) throw new Error(`${title} failed: ${command} ${args.join(' ')} exited ${result.status}`)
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
function keep(command: string, args: string[], options: { cwd: string; env?: Record<string, string> }): void {
  children.push(spawn(command, args, { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: 'inherit' }))
}
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    for (const child of children) child.kill(signal)
    process.exit(0)
  })
}

/**
 * What Stepradar needs on this machine, each checked before anything runs
 * and said in one line with where to get it. Node and pnpm stop the install;
 * Claude Code and Chrome only warn, since the studio runs without them and
 * says what waits (a forum-only operator never needs Chrome).
 */
interface Need {
  name: string
  /** The version found, an empty string when found with none to show, or null when missing. */
  found: () => string | null
  required: boolean
  why: string
  get: string
}

/** The version a command prints, or null when it is not on the PATH or fails. */
function versionOf(command: string): string | null {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8' })
  if (result.error !== undefined || result.status !== 0) return null
  return result.stdout.trim().split(/\s+/)[0] ?? ''
}

function major(version: string | null): number {
  return version === null ? 0 : Number(version.replace(/^v/, '').split('.')[0])
}

/** Chrome where each system installs it; on a system this does not know, it is taken as there. */
function chromeFound(): string | null {
  if (process.platform === 'darwin') {
    const apps = ['/Applications', path.join(process.env.HOME ?? '', 'Applications')]
    return apps.some((folder) => fs.existsSync(path.join(folder, 'Google Chrome.app'))) ? '' : null
  }
  if (process.platform === 'linux') {
    return ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].some((name) => versionOf(name) !== null) ? '' : null
  }
  return ''
}

const NEEDS: Need[] = [
  {
    name: 'Node 24',
    found: () => (major(process.versions.node) >= 24 ? process.versions.node : null),
    required: true,
    why: `This is Node ${process.versions.node}; Stepradar needs 24.`,
    get: 'https://nodejs.org (or `nvm use`, which reads .nvmrc)',
  },
  {
    name: 'pnpm 11',
    found: () => {
      const version = versionOf('pnpm')
      return major(version) >= 11 ? version : null
    },
    required: true,
    why: 'Stepradar installs and runs with pnpm 11.',
    get: 'https://pnpm.io/installation (or `corepack enable`)',
  },
  {
    name: 'Claude Code',
    found: () => versionOf('claude'),
    required: false,
    why: 'Stepradar thinks with your own Claude Code session: nothing is read or written until it listens.',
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
    const version = need.found()
    if (version !== null) {
      console.log(`  ✓ ${need.name}${version === '' ? '' : ` (${version})`}`)
      continue
    }
    console.log(`  ${need.required ? '✗' : '!'} ${need.name} is missing. ${need.why}\n    Get it: ${need.get}`)
    if (need.required) stop = true
  }
  if (stop) throw new Error('\nInstall what is marked ✗ above, then run `pnpm stepradar` again.')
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
  const convexUrl = env.VITE_CONVEX_URL ?? 'http://127.0.0.1:3220'
  const site = env.VITE_CONVEX_SITE_URL ?? 'http://127.0.0.1:3221'
  step('Building the Chrome extension', 'pnpm', ['--filter', '@stepradar/extension', 'build'], { env: { VITE_STEPRADAR_SITE_URL: site } })
  // The plugin reads where the backend answers from this file, copied with it when it is installed.
  fs.writeFileSync(path.join(repoRoot, 'apps', 'mcp', 'plugin', 'stepradar.json'), `${JSON.stringify({ convexUrl }, null, 2)}\n`)
  step('Building the Claude Code plugin', 'pnpm', ['--filter', '@stepradar/mcp', 'build'])

  console.log('\n▸ Running the backend')
  keep('pnpm', ['exec', 'convex', 'dev', '--typecheck', 'disable', '--tail-logs', 'disable'], {
    cwd: convexRoot,
    env: anonymous ? ANONYMOUS : {},
  })
  await waitForHttp(`${convexUrl}/version`)
  if (fresh)
    step('Reading real platforms, not mock data', 'pnpm', ['exec', 'convex', 'env', 'set', 'PROVIDERS_MODE', 'real'], {
      cwd: convexRoot,
      env: ANONYMOUS,
    })

  console.log('\n▸ Running the studio')
  // A Docker install's studio reads its own .env.local; an anonymous one is told where the backend answers. The studio
  // knows the folder it runs from itself (apps/studio/vite.config.ts).
  const studioEnv = env.VITE_CONVEX_URL ? { VITE_CONVEX_URL: env.VITE_CONVEX_URL } : {}
  keep('pnpm', ['exec', 'vite', '--port', String(STUDIO_PORT)], { cwd: path.join(repoRoot, 'apps', 'studio'), env: studioEnv })

  console.log(`
Stepradar runs at http://localhost:${STUDIO_PORT}. Ctrl+C stops it; your data stays.

Left to do by hand, once:
  1. Chrome: chrome://extensions, Developer mode, Load unpacked: ${path.join(repoRoot, 'apps', 'extension', 'dist')}
     In its options, Stepradar's address is ${site} already; the token comes from the studio's Settings.
  2. Claude Code: claude plugin marketplace add ${/^[\w./~-]+$/.test(repoRoot) ? repoRoot : `'${repoRoot}'`}
                  claude plugin install stepradar@stepradar
     (After an update: claude plugin update stepradar@stepradar, so it takes the new build and address.)
     Then run /stepradar:listen and keep it running: it answers for Stepradar's agents, the setup's
     proposals among them. /stepradar:inbox goes through what waits.
`)
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  for (const child of children) child.kill()
  process.exit(1)
})
