/**
 * What `pnpm stepradar` checks before it runs anything (scripts/stepradar.ts):
 * the tools Stepradar needs on this machine, a free port for the studio, and
 * Docker for an install whose backend runs in it. Each check says what is
 * wrong in one line and what to do about it. Nothing here starts a process
 * that lasts, so the checks can be tried on their own:
 * `node --experimental-strip-types -e "import('./scripts/preflight.ts').then((m) => m.checkNeeds())"`.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** A check that failed and stops `pnpm stepradar`: what is wrong and what to do, already worded for the terminal. */
export class Stop extends Error {}

/**
 * What a check saw: there (with its version when it has one to show), there
 * but older than the version Stepradar is built on (it runs, with a warning),
 * too old to run, missing, or not checkable here.
 */
type Found =
  | { kind: 'found'; version: string | null }
  | { kind: 'behind'; version: string; tested: string }
  | { kind: 'older'; version: string }
  | { kind: 'missing' }
  | { kind: 'unchecked' }

/**
 * What Stepradar needs on this machine, each said in one line with where to
 * get it. Node and pnpm stop the install; Claude Code and Chrome only warn,
 * since the studio runs without them and says what waits (a forum-only
 * operator never needs Chrome).
 */
interface Need {
  name: string
  found: () => Found
  required: boolean
  why: string
  get: string
}

/**
 * The version a command prints, or null when it is not on the PATH, fails or
 * hangs. On Windows pnpm and claude are .cmd scripts, which only a shell runs.
 */
function versionOf(command: string): string | null {
  const result = spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 5000, shell: process.platform === 'win32' })
  if (result.error !== undefined || result.status !== 0) return null
  return result.stdout.trim().split(/\s+/)[0] ?? null
}

/** A version's numbers, major first: "v24.21.0" is [24, 21, 0]. */
function numbers(version: string): number[] {
  return version
    .replace(/^v/, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
}

/** Whether `version` is at least `least`, compared number by number. */
export function atLeast(version: string, least: string): boolean {
  const have = numbers(version)
  const want = numbers(least)
  for (let index = 0; index < want.length; index++) {
    const a = have[index] ?? 0
    const b = want[index] ?? 0
    if (a !== b) return a > b
  }
  return true
}

/**
 * A tool's version against the one Stepradar is built on (`tested`): at it or
 * newer, behind it within its major version, which runs, older than that, or
 * missing.
 */
export function versionFound(version: string | null, tested: string): Found {
  if (version === null) return { kind: 'missing' }
  if (atLeast(version, tested)) return { kind: 'found', version }
  const major = numbers(tested)[0] ?? 0
  return atLeast(version, String(major)) ? { kind: 'behind', version, tested } : { kind: 'older', version }
}

/** The Node version the repository runs on (.nvmrc). */
function nodeWanted(): string {
  return fs.readFileSync(path.join(repoRoot, '.nvmrc'), 'utf8').trim()
}

/** The pnpm version the repository names in package.json's `packageManager`, as its major: `pnpm@11.0.9` wants 11. */
function pnpmWanted(): string {
  const manifest: unknown = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const named = typeof manifest === 'object' && manifest !== null && 'packageManager' in manifest ? manifest.packageManager : null
  const match = typeof named === 'string' ? /^pnpm@(\d+)/.exec(named) : null
  if (match?.[1] === undefined) throw new Stop('package.json names no pnpm version in packageManager.')
  return match[1]
}

/** Chrome where macOS and Linux install it; another system is not checked. */
function chromeFound(): Found {
  if (process.platform === 'darwin') {
    const home = process.env.HOME
    const apps = home === undefined ? ['/Applications'] : ['/Applications', path.join(home, 'Applications')]
    const there = apps.some((folder) => fs.existsSync(path.join(folder, 'Google Chrome.app')))
    return there ? { kind: 'found', version: null } : { kind: 'missing' }
  }
  if (process.platform === 'linux') {
    const there = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].some((name) => versionOf(name) !== null)
    return there ? { kind: 'found', version: null } : { kind: 'missing' }
  }
  return { kind: 'unchecked' }
}

function needs(): Need[] {
  const node = nodeWanted()
  const pnpm = pnpmWanted()
  return [
    {
      name: `Node ${numbers(node)[0]}`,
      found: () => versionFound(process.versions.node, node),
      required: true,
      why: `Stepradar runs on Node ${node}, the version in .nvmrc.`,
      get: '`nvm install && nvm use` in this folder (both read .nvmrc), or https://nodejs.org',
    },
    {
      name: `pnpm ${pnpm}`,
      found: () => versionFound(versionOf('pnpm'), pnpm),
      required: true,
      why: `Stepradar installs and runs with pnpm ${pnpm}.`,
      get: '`corepack enable` in this folder, or https://pnpm.io/installation',
    },
    {
      name: 'Claude Code',
      found: () => {
        const version = versionOf('claude')
        return version === null ? { kind: 'missing' } : { kind: 'found', version }
      },
      required: false,
      why: 'Stepradar thinks with your own Claude Code session: nothing is judged or drafted until it listens.',
      get: 'https://claude.com/claude-code',
    },
    {
      name: 'Google Chrome',
      found: chromeFound,
      required: false,
      why: 'Stepradar reads Reddit, X and LinkedIn through its extension in your Chrome. Skip it if you only use forums.',
      get: 'https://www.google.com/chrome',
    },
  ]
}

/** Says what is there and what is missing; stops when something Stepradar cannot run without is missing. */
export function checkNeeds(): void {
  console.log('\n▸ Checking what Stepradar needs')
  let stop = false
  for (const need of needs()) {
    const found = need.found()
    if (found.kind === 'found') {
      console.log(`  ✓ ${need.name}${found.version === null ? '' : ` (${found.version})`}`)
      continue
    }
    if (found.kind === 'unchecked') {
      console.log(`  ? ${need.name}: not checked on this system. ${need.why}`)
      continue
    }
    if (found.kind === 'behind') {
      console.log(
        `  ! ${need.name}: ${found.version} is installed, older than the ${found.tested} Stepradar is built on. It should run.\n    Update: ${need.get}`
      )
      continue
    }
    const what = found.kind === 'older' ? `is needed; ${found.version} is installed` : 'is missing'
    console.log(`  ${need.required ? '✗' : '!'} ${need.name} ${what}. ${need.why}\n    Get it: ${need.get}`)
    if (need.required) stop = true
  }
  if (stop) throw new Stop('Install what is marked ✗ above, then run `pnpm stepradar` again.')
}

/** Whether nothing listens on `port` on this machine yet. */
export async function portFree(port: number): Promise<boolean> {
  // A server on localhost may hold it on one family alone, which a listen on every address does not see.
  for (const host of ['127.0.0.1', '::1', undefined]) {
    if (!(await freeOn(port, host))) return false
  }
  return true
}

/** Whether `port` can be listened on at `host`; a host this machine lacks (no IPv6) holds nothing. */
function freeOn(port: number, host: string | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', (error: NodeJS.ErrnoException) => resolve(error.code !== 'EADDRINUSE'))
    server.once('listening', () => server.close(() => resolve(true)))
    server.listen(port, host)
  })
}

/** Stops when the studio's port is taken, most often by a Stepradar already running in another terminal. */
export async function checkStudioPort(port: number): Promise<void> {
  if (await portFree(port)) return
  throw new Stop(
    [
      `Port ${port} is taken, so the studio cannot run there.`,
      `  - Stepradar may already run in another terminal: open http://localhost:${port}, or stop it there with Ctrl+C.`,
      `  - Or another app uses the port: run Stepradar on another one with \`PORT=${port + 1} pnpm stepradar\`.`,
      `  To see what holds it: lsof -i :${port}`,
    ].join('\n')
  )
}

/**
 * Stops unless Docker answers, for an install whose backend runs in it
 * (`pnpm backend:up` made it), with what to open or install.
 */
export function checkDocker(): void {
  const result = spawnSync('docker', ['info'], { encoding: 'utf8', timeout: 15_000 })
  if (result.error !== undefined && 'code' in result.error && result.error.code === 'ENOENT') {
    throw new Stop(
      [
        'Docker is not installed, and this install’s backend runs in it (`pnpm backend:up` made it).',
        '  Install OrbStack (https://orbstack.dev) or Docker Desktop (https://www.docker.com/products/docker-desktop), then run `pnpm stepradar` again.',
      ].join('\n')
    )
  }
  if (result.status === 0) return
  const open = process.platform === 'darwin' ? ' On a Mac: `open -a OrbStack` (or `open -a Docker`).' : ''
  throw new Stop(
    [
      'Docker is not running, and this install’s backend runs in it.',
      `  Start OrbStack or Docker Desktop.${open} Once \`docker info\` answers, run \`pnpm stepradar\` again.`,
    ].join('\n')
  )
}
