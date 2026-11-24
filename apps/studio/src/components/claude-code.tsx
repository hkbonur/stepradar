import { LISTEN_COMMAND } from '@stepradar/shared'
import { CopyCommand } from './copy-button'
import { pluginInstall, stepradarFolder } from '@/lib/plugin-install'

const PLUGIN_INSTALL = pluginInstall(stepradarFolder())

/** How a Claude Code session comes to listen for Stepradar: the plugin, installed once, then `/stepradar:listen`, each with Copy. */
export function ClaudeCodeCommands() {
  return (
    <ol className="space-y-4 text-sm">
      <li className="space-y-2">
        <p>
          <span className="font-medium">{PLUGIN_INSTALL.named ? 'Install the plugin, once:' : 'Install the plugin, once,'}</span>
          {!PLUGIN_INSTALL.named && <span className="text-graphite"> from the folder Stepradar is in:</span>}
        </p>
        {PLUGIN_INSTALL.commands.map((command) => (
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
