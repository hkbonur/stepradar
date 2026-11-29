import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { KEEP_LISTENING_REASON, keepListening, readLoop, type TranscriptLine } from './listen-loop'

/**
 * The plugin's Stop hook (plugin/hooks/hooks.json): while the session
 * listens for Stepradar, it blocks the turn from ending and sends the
 * session back to `model_wait` (src/listen-loop.ts). Anything it cannot
 * read lets the turn end, as a session without the hook would.
 */

type StopInput = { session_id?: unknown; transcript_path?: unknown; stop_hook_active?: unknown }

/** Where the hook keeps the wait count it last blocked at, one file per session. */
const stateFile = (sessionId: string) => path.join(os.tmpdir(), `stepradar-listen-${sessionId.replace(/[^\w-]/g, '')}.json`)

function lastBlock(file: string): number | null {
  if (!fs.existsSync(file)) return null
  const { waits } = JSON.parse(fs.readFileSync(file, 'utf8')) as { waits?: unknown }
  return typeof waits === 'number' ? waits : null
}

function transcript(file: string): TranscriptLine[] {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as TranscriptLine)
}

function main(input: StopInput): void {
  if (typeof input.session_id !== 'string' || typeof input.transcript_path !== 'string') return
  const state = stateFile(input.session_id)
  const loop = readLoop(transcript(input.transcript_path))
  // The count only matters within one turn the hook already held: a fresh turn always gets sent back once.
  const waitsAtLastBlock = input.stop_hook_active === true ? lastBlock(state) : null
  if (!keepListening(loop, waitsAtLastBlock)) {
    fs.rmSync(state, { force: true })
    return
  }
  fs.writeFileSync(state, JSON.stringify({ waits: loop.waits }))
  process.stdout.write(JSON.stringify({ decision: 'block', reason: KEEP_LISTENING_REASON }))
}

try {
  main(JSON.parse(fs.readFileSync(0, 'utf8')) as StopInput)
} catch (error) {
  process.stderr.write(`Stepradar's Stop hook could not read this session, so it lets the turn end: ${String(error)}\n`)
}
