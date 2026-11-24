/**
 * What installs Stepradar's plugin in Claude Code: its marketplace, which is
 * the folder Stepradar is in, then the plugin. `pnpm stepradar` tells the
 * studio that folder (VITE_STEPRADAR_REPO); a studio run any other way names
 * `./`, to run from that folder.
 */
export interface PluginInstall {
  commands: readonly [string, string]
  /** Whether the commands name the folder; when not, they are run from it. */
  named: boolean
}

export function pluginInstall(repo: string | null): PluginInstall {
  const folder = repo === null ? './' : shellWord(repo)
  return {
    commands: [`claude plugin marketplace add ${folder}`, 'claude plugin install stepradar@stepradar'],
    named: repo !== null,
  }
}

/** A path as one word of a shell command: as it is when it holds nothing a shell reads, else in single quotes. */
function shellWord(path: string): string {
  if (/^[\w./~-]+$/.test(path)) return path
  return `'${path.replaceAll("'", `'\\''`)}'`
}

/** The folder `pnpm stepradar` passed the studio, or null when it was run without it. */
export function stepradarFolder(): string | null {
  const repo: unknown = import.meta.env.VITE_STEPRADAR_REPO
  return typeof repo === 'string' && repo.trim() !== '' ? repo.trim() : null
}
