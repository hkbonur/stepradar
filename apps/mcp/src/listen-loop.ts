/**
 * Whether a Claude session that listens for Stepradar may end its turn
 * (plugin/hooks/hooks.json, src/stop-hook.ts). A turn that ends while the
 * loop runs leaves every ask unanswered until the operator runs
 * /stepradar:listen again, and a session ends its turn whenever it writes a
 * line with no tool call ("still listening"), whatever the skill says. So
 * the Stop hook sends it back to `model_wait` until the operator says stop.
 */

/** The tool the listen loop calls, as a transcript names it: behind the plugin's MCP prefix. */
const isWait = (name: string) => name.startsWith('mcp__plugin_stepradar_') && name.endsWith('__model_wait')

/**
 * What the operator writes to end the loop (skills/listen/SKILL.md): "stop"
 * alone, or stop listening or answering in words. Claude Code may record
 * this hook's own block as "Stop hook feedback", which is not the operator.
 */
const STOP = /^\s*stop[.!]?\s*$|\bstop (?:listening|answering)\b/i
const HOOK_FEEDBACK = /^\s*Stop hook feedback/

type Block = { type: string; name?: string; id?: string; tool_use_id?: string; is_error?: boolean; text?: string }

/** One line of a Claude Code transcript (JSON Lines), the fields this reads. */
export type TranscriptLine = {
  type?: string
  isMeta?: boolean
  isCompactSummary?: boolean
  message?: { role?: string; content?: string | Block[] }
}

/** What the transcript says about the loop: how often it waited, and whether it still should. */
export type Loop = { waits: number; listening: boolean }

/** The text the operator typed in a line, or null for a tool's result, a skill's body or a summary. */
function operatorText(line: TranscriptLine): string | null {
  if (line.type !== 'user' || line.isMeta || line.isCompactSummary) return null
  const content = line.message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content) || content.some((block) => block.type === 'tool_result')) return null
  return content.map((block) => block.text ?? '').join('\n')
}

/**
 * Reads a transcript: the loop runs once `model_wait` was called after the
 * operator's last stop, and stops when that last wait failed (the backend
 * is down, or the plugin is older than it), so the session can say why.
 */
export function readLoop(lines: TranscriptLine[]): Loop {
  let waits = 0
  let waitsSinceStop = 0
  let lastWait: string | null = null
  let lastWaitFailed = false
  for (const line of lines) {
    const text = operatorText(line)
    if (text !== null) {
      if (STOP.test(text) && !HOOK_FEEDBACK.test(text)) waitsSinceStop = 0
      continue
    }
    const content = line.message?.content
    if (!Array.isArray(content)) continue
    for (const block of content) {
      if (block.type === 'tool_use' && block.name !== undefined && isWait(block.name)) {
        waits += 1
        waitsSinceStop += 1
        lastWait = block.id ?? null
        lastWaitFailed = false
      }
      if (block.type === 'tool_result' && lastWait !== null && block.tool_use_id === lastWait) lastWaitFailed = block.is_error === true
    }
  }
  return { waits, listening: waitsSinceStop > 0 && !lastWaitFailed }
}

/**
 * Whether to send the session back to `model_wait`. `waitsAtLastBlock` is
 * the count when this hook last sent it back in the same turn: a session
 * that came back without waiting once more ignores the hook, and is let go
 * rather than sent round with no end.
 */
export function keepListening(loop: Loop, waitsAtLastBlock: number | null): boolean {
  if (!loop.listening) return false
  return waitsAtLastBlock === null || loop.waits > waitsAtLastBlock
}

export const KEEP_LISTENING_REASON =
  "This session listens for Stepradar: call model_wait again now, with no message before it. Only the operator saying stop ends the loop; a turn that ends here leaves Stepradar's asks unanswered."
