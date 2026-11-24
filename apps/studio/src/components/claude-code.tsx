import { LISTEN_COMMAND } from '@stepradar/shared'
import { CopyCommand } from './copy-button'

/** What installs Stepradar's plugin in Claude Code, run once from the folder Stepradar is in (CLAUDE.md). */
const PLUGIN_INSTALL = ['claude plugin marketplace add ./', 'claude plugin install stepradar@stepradar'] as const

/** How a Claude Code session comes to listen for Stepradar: the plugin, installed once, then `/stepradar:listen`, each with Copy. */
export function ClaudeCodeCommands() {
  return (
    <ol className="space-y-4 text-sm">
      <li className="space-y-2">
        <p>
          <span className="font-medium">Install the plugin, once,</span>{' '}
          <span className="text-graphite">from the folder Stepradar is in:</span>
        </p>
        {PLUGIN_INSTALL.map((command) => (
          <CopyCommand key={command} command={command} />
        ))}
      </li>
      <li className="space-y-2">
        <p>
          <span className="font-medium">Then, in Claude Code,</span>{' '}
          <span className="text-graphite">run this and keep it running: it answers for Stepradar's agents.</span>
        </p>
        <CopyCommand command={LISTEN_COMMAND} />
      </li>
    </ol>
  )
}
