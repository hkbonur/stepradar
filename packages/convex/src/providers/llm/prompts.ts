import { WRITING_RULES, handleOf } from '@stepradar/shared'
import type { WriterMemory } from '../../core/memory'
import type { AccountBrief } from './types'

/** What every writer's prompt says the same way (claude.ts, backlinkMessage.ts): who writes, how, and what it keeps. */

/**
 * The operator's rules and facts for the account (core/memory.ts
 * `writerMemory`): the rules, which the draft never breaks, and the facts it
 * knows. Each part is left out while it is empty.
 */
export function memoryInstruction(memory: WriterMemory): string {
  return [
    memory.rules.length > 0 ? `Rules you keep, from your operator; never break one:\n- ${memory.rules.join('\n- ')}` : '',
    memory.facts.length > 0 ? `What you know about your readers and your niche:\n- ${memory.facts.join('\n- ')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The operator's pitch inside a parenthesis of the prompt: its closing full stop would end the sentence around it. */
export function pitchWords(pitch: string): string {
  return pitch.trim().replace(/[.!]+$/, '')
}

/** Who writes a reply or a message, and how it writes (shared `WRITING_RULES`). The tone follows in the request. */
export function writerSystem(account: AccountBrief): string {
  return [
    `You are ${handleOf(account)}, who takes part on ${account.placeName}. What you talk about and who you talk to: ${account.niche}`,
    `How you write:\n- ${WRITING_RULES.join('\n- ')}`,
  ].join('\n')
}

/** The account's tone, in English: who it is and how it speaks, in the operator's words. */
export function toneInstruction(account: AccountBrief): string {
  return `Write in English. Who you are and how you speak:\n${account.tone}`
}
