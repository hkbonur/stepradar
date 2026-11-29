import { describe, expect, it } from 'vitest'
import { keepListening, readLoop, type TranscriptLine } from '../src/listen-loop'

const WAIT = 'mcp__plugin_stepradar_stepradar__model_wait'

const said = (content: string): TranscriptLine => ({ type: 'user', message: { role: 'user', content } })
const called = (id: string, name = WAIT): TranscriptLine => ({
  type: 'assistant',
  message: { role: 'assistant', content: [{ type: 'tool_use', id, name }] },
})
const result = (id: string, failed = false): TranscriptLine => ({
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: failed }] },
})
const wrote = (text: string): TranscriptLine => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })

describe('readLoop', () => {
  it('listens once the session waited, and counts every wait', () => {
    const lines = [said('/stepradar:listen'), called('a'), result('a'), called('b'), result('b'), wrote('Still listening.')]
    expect(readLoop(lines)).toEqual({ waits: 2, listening: true })
  })

  it('does not listen in a session that never waited', () => {
    expect(readLoop([said('What waits?'), called('a', 'mcp__plugin_stepradar_stepradar__inbox'), result('a')]).listening).toBe(false)
  })

  it('stops when the operator says stop, and listens again after the next wait', () => {
    const stopped = [called('a'), result('a'), said('stop')]
    expect(readLoop(stopped).listening).toBe(false)
    expect(readLoop([...stopped, said('/stepradar:listen'), called('b'), result('b')]).listening).toBe(true)
  })

  it('keeps listening through a question from the operator that only mentions stopping', () => {
    const lines = [called('a'), result('a'), said('Why did the bus stop at the thread?'), wrote('Because.')]
    expect(readLoop(lines).listening).toBe(true)
  })

  it('reads "stop listening" in a sentence as stop, and its own hook feedback not', () => {
    expect(readLoop([called('a'), result('a'), said('Please stop listening now')]).listening).toBe(false)
    expect(readLoop([called('a'), result('a'), said('Stop hook feedback: stop listening')]).listening).toBe(true)
  })

  it('lets the turn end after a wait that failed, so the session says why', () => {
    expect(readLoop([called('a'), result('a', true)]).listening).toBe(false)
  })

  it('reads a tool result, a skill body and a summary as not the operator', () => {
    const lines: TranscriptLine[] = [
      called('a'),
      result('a'),
      { type: 'user', isMeta: true, message: { content: 'stop' } },
      { type: 'user', isCompactSummary: true, message: { content: 'stop' } },
    ]
    expect(readLoop(lines).listening).toBe(true)
  })
})

describe('keepListening', () => {
  it('sends a listening session back on a fresh turn', () => {
    expect(keepListening({ waits: 3, listening: true }, null)).toBe(true)
  })

  it('sends it back again once it waited since the last time', () => {
    expect(keepListening({ waits: 4, listening: true }, 3)).toBe(true)
  })

  it('lets it go when it came back without waiting, so the hook never spins', () => {
    expect(keepListening({ waits: 3, listening: true }, 3)).toBe(false)
  })

  it('lets a session that does not listen end its turn', () => {
    expect(keepListening({ waits: 3, listening: false }, null)).toBe(false)
  })
})
