import { describe, expect, it } from 'vitest'
import { disclosureProblems, mayNameSponsor, messageDisclosureProblems, sponsorPolicy, type DisclosureContext } from './disclosure'

const LINE = "I'm building Formstep, so take this with salt."

const CONTEXT: DisclosureContext = {
  platform: 'reddit',
  sponsorName: 'Formstep',
  affiliationLine: LINE,
  community: { name: 'n8n', selfPromotion: 'allowed' },
  week: { posted: 19, named: 1 },
  operatorAsked: false,
  threadNamesSponsor: false,
  ranked: false,
}

describe('the ground rules on a reply draft', () => {
  it('lets a reply that names nobody through, and one that names the sponsor with the affiliation line where it may', () => {
    expect(disclosureProblems('Cap the retries.', CONTEXT)).toEqual([])
    expect(disclosureProblems(`${LINE} Formstep does that.`, CONTEXT)).toEqual([])
    expect(mayNameSponsor(CONTEXT)).toBe(true)
  })

  it('asks for the affiliation line as written whenever the sponsor is named (rule 1)', () => {
    expect(disclosureProblems('Formstep does that.', CONTEXT)).toEqual([`A reply that names Formstep says "${LINE}" as written.`])
  })

  it('keeps the sponsor out of a community that forbids self-promotion, even when the operator asked (rule 3)', () => {
    const forbidden = { ...CONTEXT, community: { name: 'n8n', selfPromotion: 'forbidden' as const }, operatorAsked: true }
    expect(disclosureProblems(`${LINE} Formstep does that.`, forbidden)).toEqual(['Leave Formstep out: r/n8n says no self-promotion.'])
    expect(mayNameSponsor(forbidden)).toBe(false)
  })

  it("caps the week's share of replies naming the sponsor at the dial, unless the operator asked (rule 4)", () => {
    const full = { ...CONTEXT, week: { posted: 9, named: 1 } }
    expect(disclosureProblems(`${LINE} Formstep does that.`, full)).toEqual([
      'Leave Formstep out: 1 of the 9 replies this week, posted or waiting for you, named it, and the dial allows 10%.',
    ])
    expect(mayNameSponsor(full)).toBe(false)
    expect(disclosureProblems(`${LINE} Formstep does that.`, { ...full, operatorAsked: true })).toEqual([])
  })

  it('leaves the dial out of an answer to a thread that names the sponsor, and keeps the other rules (ADR 0007)', () => {
    const full = { ...CONTEXT, week: { posted: 9, named: 1 }, threadNamesSponsor: true }
    expect(mayNameSponsor(full)).toBe(true)
    expect(disclosureProblems(`${LINE} Formstep does that.`, full)).toEqual([])
    expect(disclosureProblems('Formstep does that.', full)).toEqual([`A reply that names Formstep says "${LINE}" as written.`])
    expect(mayNameSponsor({ ...full, community: { name: 'n8n', selfPromotion: 'forbidden' } })).toBe(false)
  })

  it('leaves the dial out of a reply on a ranked thread, and keeps the other rules (ADR 0018)', () => {
    const full = { ...CONTEXT, week: { posted: 9, named: 1 }, ranked: true }
    expect(mayNameSponsor(full)).toBe(true)
    expect(disclosureProblems(`${LINE} Formstep does that.`, full)).toEqual([])
    expect(disclosureProblems('Formstep does that.', full)).toEqual([`A reply that names Formstep says "${LINE}" as written.`])
    expect(mayNameSponsor({ ...full, community: { name: 'n8n', selfPromotion: 'forbidden' } })).toBe(false)
  })

  it('asks a message to a switcher to name the sponsor with the affiliation line (rule 1)', () => {
    const context = { sponsorName: 'Formstep', sender: { kind: 'account', affiliationLine: LINE } } as const
    expect(messageDisclosureProblems(`Hi Sam. ${LINE} Formstep does that.`, context)).toEqual([])
    expect(messageDisclosureProblems('Hi Sam, try another tool.', context)).toEqual(['Name Formstep: the message is about it.'])
    expect(messageDisclosureProblems('Formstep does that.', context)).toEqual([`A message that names Formstep says "${LINE}" as written.`])
  })

  it('asks a message from the operator to say, in their own words, that they build the sponsor (ADR 0016)', () => {
    const context = { sponsorName: 'Formstep', sender: { kind: 'founder' } } as const
    expect(messageDisclosureProblems("I'm building Formstep, a tool for client intake.", context)).toEqual([])
    expect(messageDisclosureProblems('Formstep, a tool we built for intake, could fit.', context)).toEqual([])
    expect(messageDisclosureProblems('I’m the founder of Formstep.', context)).toEqual([])
    expect(messageDisclosureProblems('Formstep is a tool for client intake.', context)).toEqual([
      `Say you build Formstep ("I'm building Formstep"): never write as a reviewer, a customer or someone who found it.`,
    ])
  })

  it('refuses to check a reply or a message that names the sponsor for an account without an affiliation line', () => {
    expect(() => disclosureProblems('Formstep does that.', { ...CONTEXT, affiliationLine: ' ' })).toThrow(
      'the account has no affiliation line'
    )
    expect(() =>
      messageDisclosureProblems('Formstep does that.', { sponsorName: 'Formstep', sender: { kind: 'account', affiliationLine: '' } })
    ).toThrow('the account has no affiliation line')
  })
})

describe('whether a draft may name the sponsor, in words for the brief', () => {
  it('says the community forbids it, the dial is full, or why it may', () => {
    expect(sponsorPolicy({ ...CONTEXT, community: { name: 'n8n', selfPromotion: 'forbidden' } })).toEqual({
      allowed: false,
      why: 'r/n8n says no self-promotion, so a reply here never names Formstep.',
    })
    expect(sponsorPolicy({ ...CONTEXT, week: { posted: 9, named: 1 } })).toEqual({
      allowed: false,
      why: '1 of the 9 replies this week named Formstep, and the dial allows 10% unasked.',
    })
    expect(sponsorPolicy(CONTEXT)).toEqual({
      allowed: true,
      why: `r/n8n's rules allow self-promotion; a reply that names Formstep says "${LINE}" as written.`,
    })
    expect(sponsorPolicy({ ...CONTEXT, community: null }).why).toMatch(/^No rules were read for this thread's community;/)
  })
})
