import { EMAIL_WRITING_RULES, WRITING_RULES, handleOf } from '@stepradar/shared'
import type { WriterMemory } from '../../core/memory'
import type { AccountBrief } from './types'

/** What every writer's prompt says the same way (claude.ts, backlinkMessage.ts): who writes, how, and what it keeps. */

/** A prompt's parts, each its own paragraph; a part left empty is left out. */
export function paragraphs(parts: readonly string[]): string {
  return parts.filter(Boolean).join('\n\n')
}

/** What was wrong with the last draft or answer, on a retry; nothing on the first try. */
export function problemsInstruction(problems: readonly string[], last: 'draft' | 'answer'): string {
  return problems.length > 0 ? `Your last ${last} fell short. Fix every one of these:\n- ${problems.join('\n- ')}` : ''
}

/**
 * The operator's rules and facts for the account (core/memory.ts
 * `writerMemory`): the rules, which the draft never breaks, and the facts it
 * knows. Each part is left out while it is empty.
 */
export function memoryInstruction(memory: WriterMemory): string {
  return paragraphs([
    memory.rules.length > 0 ? `Rules you keep, from your operator; never break one:\n- ${memory.rules.join('\n- ')}` : '',
    memory.facts.length > 0 ? `What you know about your readers and your niche:\n- ${memory.facts.join('\n- ')}` : '',
  ])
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

/**
 * Who writes an email or a private message as the operator themselves (ADR
 * 0016): the founder of the sponsor, writing to one person, in the email
 * rules (shared `EMAIL_WRITING_RULES`). The writing guide sets the rest.
 */
export function founderSystem(sponsorName: string): string {
  return [
    `You draft emails and private messages for the founder of ${sponsorName}, written as them, in the first person, to one person at a time. They read, change and send each one themselves.`,
    `How you write:\n- ${EMAIL_WRITING_RULES.join('\n- ')}`,
  ].join('\n')
}

/**
 * The operator's writing guide for this kind of draft (shared
 * `writingGuideFor`), tagged so its examples read as a shape: the rest
 * of the prompt, and code's checks, win where they disagree.
 */
export function guideInstruction(guide: string): string {
  return [
    `Your operator's writing guide for this kind of draft:\n<writing_guide>\n${guide.trim()}\n</writing_guide>`,
    'Follow the guide. Where it disagrees with the other instructions here, they win: code checks them. Copy a line word for word only where the guide says it stays the same. Any other example in it shows a shape and a tone, never words to copy: write this draft for this person alone.',
  ].join('\n')
}
