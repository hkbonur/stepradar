import { describe, expect, it } from 'vitest'
import { SWITCHER_MESSAGE_LIMIT, messageShapeProblems, profileCompetitor, quotedIn } from './switchers'

describe('switchers', () => {
  it('takes a quote as evidence only when the post holds every part of it, in any case and spacing', () => {
    const post = 'The Jotform node rejects our Enterprise domain,\n so we\u2019re stuck with webhooks.'
    expect(quotedIn(post, "jotform node rejects our enterprise domain, so we're stuck")).toBe(true)
    expect(quotedIn(post, '"The Jotform node rejects ... stuck with webhooks."')).toBe(true)
    expect(quotedIn(post, 'Jotform is too expensive')).toBe(false)
    expect(quotedIn(post, '...')).toBe(false)
  })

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
