import { describe, expect, it } from 'vitest'
import { SWITCHER_MESSAGE_LIMIT, messageShapeProblems, profileCompetitor } from './switchers'

describe('switchers', () => {
  it('names a competitor as the profile spells it, and none the profile leaves out', () => {
    expect(profileCompetitor(' jotform ', ['Typeform', 'Jotform'])).toBe('Jotform')
    expect(profileCompetitor('Airtable', ['Typeform', 'Jotform'])).toBeNull()
  })

  it('holds a message to something said, within the limit, with no link', () => {
    expect(messageShapeProblems('Hi Sam, want to hear more?')).toEqual([])
    expect(messageShapeProblems('  ')).toEqual(['Write the message.'])
    expect(messageShapeProblems('a'.repeat(SWITCHER_MESSAGE_LIMIT + 1))).toEqual([
      `A message is at most ${SWITCHER_MESSAGE_LIMIT} characters; this one is ${SWITCHER_MESSAGE_LIMIT + 1}.`,
    ])
    expect(messageShapeProblems('See https://formstep.io')).toEqual([
      'Leave links out of the message; your operator adds one if they want.',
    ])
  })
})
