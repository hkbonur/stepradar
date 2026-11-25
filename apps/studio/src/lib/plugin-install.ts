/**
 * What installs Stepradar's plugin in Claude Code: its marketplace, which is
 * the folder Stepradar is in, then the plugin. The studio served on the
 * operator's machine knows that folder (VITE_STEPRADAR_REPO, set by
 * vite.config.ts); a build for hosting names `./`, to run from that folder.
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

/** Where the built extension is, to load unpacked in Chrome: in the folder Stepradar is in, or relative to it. */
export function extensionFolder(repo: string | null): string {
  return repo === null ? 'apps/extension/dist' : `${repo.replace(/\/$/, '')}/apps/extension/dist`
}

/** The folder Stepradar is in, as the served studio knows it, or null in a build for hosting. */
export function stepradarFolder(): string | null {
  const repo: unknown = import.meta.env.VITE_STEPRADAR_REPO
  return typeof repo === 'string' && repo.trim() !== '' ? repo.trim() : null
}
