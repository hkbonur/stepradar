import { describe, expect, it } from 'vitest'
import {
  backlinkMessageProblems,
  closingProblems,
  subjectProblems,
  BACKLINK_MESSAGES_PER_WEEK,
  messageAsSent,
  nextMessageAt,
  paragraphsFromGuide,
  programParagraph,
  tooLikeEarlier,
} from './backlink-message'
import { byBacklinkOrder, hostsManySites, registrableDomain, trafficRankWords } from './backlink-pass'
import { DAY_MS } from './words'
import { writingTells } from './writing'
import { DEFAULT_WRITING_GUIDES } from './writing-guides'

describe('backlinks ranked by what was measured (ADR 0014, decision 3)', () => {
  it('ranks the domain a host is registered under, as Tranco does', () => {
    expect(registrableDomain('www.zapier.com')).toBe('zapier.com')
    expect(registrableDomain('blog.hubspot.com')).toBe('hubspot.com')
    // A writer's site on a hosting domain is a site of its own (ADR 0019).
    expect(registrableDomain('ada.substack.com')).toBe('ada.substack.com')
    expect(registrableDomain('www.substack.com')).toBe('substack.com')
    expect(registrableDomain('medium.com')).toBe('medium.com')
    expect([hostsManySites('medium.com'), hostsManySites('github.com'), hostsManySites('karbonhq.com')]).toEqual([true, true, false])
    expect(registrableDomain('shop.example.co.uk')).toBe('example.co.uk')
    expect(registrableDomain('emergent.sh')).toBe('emergent.sh')
  })

  it('orders by Google’s position, then the rank, a domain outside the million after a ranked one', () => {
    const at = (position: number, trafficRank: Parameters<typeof byBacklinkOrder>[0]['trafficRank']) => ({
      google: { position, query: 'q' },
      trafficRank,
    })
    const sorted = [at(2, { kind: 'ranked', rank: 10 }), at(1, { kind: 'outside' }), at(1, { kind: 'ranked', rank: 20_814 })].sort(
      byBacklinkOrder
    )
    expect(sorted.map(({ google, trafficRank }) => [google.position, trafficRank.kind])).toEqual([
      [1, 'ranked'],
      [1, 'outside'],
      [2, 'ranked'],
    ])
    expect(trafficRankWords({ kind: 'ranked', rank: 20814 })).toBe('Tranco #20,814')
  })
})

describe('a message to a backlink’s site (ADR 0014, decisions 5 and 8; ADR 0016)', () => {
  const sponsorUrl = 'https://formstep.io'
  const mention = { kind: 'mention', signupUrl: 'https://formstep.affonso.io' } as const
  // The operator's own example of a first message (ADR 0016), as the writer writes it.
  const EXAMPLE = [
    'Hi,',
    'I was reading your guide to client onboarding for accounting firms and thought Formstep might be worth mentioning.',
    "I'm building Formstep, a tool that helps businesses collect client details, documents, signatures and payments through forms or a single link. It also handles follow-ups and uses AI to check submitted answers, so there's less manual chasing when information is missing.",
    "I noticed you recommend using standardized forms in your onboarding checklist. That's actually one of the things Formstep is built for.",
    'Would you be open to including it in the article, either in the tools list or as a resource in the checklist?',
    "Here's the website if you'd like to take a look: https://formstep.io",
    "We also have an affiliate program if that's something you're interested in. It offers commissions on referred customers: https://formstep.affonso.io",
    "No worries if it's not a fit. Just let me know, and I won't follow up.",
    'Best,',
  ].join('\n\n')

  it('passes the operator’s own example, which names the program with its link and closes with a way to say no', () => {
    expect(backlinkMessageProblems(EXAMPLE, sponsorUrl, mention, null)).toEqual([])
    expect(closingProblems(EXAMPLE)).toEqual([])
    expect(writingTells(EXAMPLE, [])).toEqual([])
  })

  it('links only the sponsor’s site and the signup page, and names the program only where asked, with no terms', () => {
    expect(backlinkMessageProblems('See https://formstep.io.', sponsorUrl, { kind: 'none' }, null)).toEqual([])
    expect(backlinkMessageProblems('See https://formstep.io/pricing', sponsorUrl, { kind: 'none' }, null)).toEqual([
      'Link only formstep.io; leave out https://formstep.io/pricing.',
    ])
    expect(backlinkMessageProblems('Our affiliate program pays well.', sponsorUrl, { kind: 'none' }, null)).toEqual([
      'Leave the affiliate program out of this message.',
    ])
    expect(backlinkMessageProblems('See https://formstep.io.', sponsorUrl, mention, null)).toEqual([
      'Mention the affiliate program once, in a short line of its own with its link: https://formstep.affonso.io',
    ])
    expect(backlinkMessageProblems('Our affiliate program pays 20%: https://formstep.affonso.io', sponsorUrl, mention, null)).toEqual([
      'Name no commission, rate, amount or window: the terms come later, if they ask.',
    ])
  })

  it('asks a message written cold to close with a way to say no, and a thread’s start for a short subject', () => {
    expect(closingProblems('Would you consider it?\n\nBest,')).toHaveLength(1)
    expect(closingProblems('If it’s not relevant, I won’t write again.')).toEqual([])
    expect(subjectProblems('A suggestion for your onboarding guide')).toEqual([])
    expect(subjectProblems(' ')).toEqual(['Write a subject line.'])
    expect(subjectProblems('x'.repeat(81))).toEqual(['A subject is at most 80 characters; this one is 81.'])
  })

  it('adds the program’s terms after an answer, in its own words', () => {
    const program = programParagraph('Formstep', {
      url: 'https://formstep.affonso.io',
      commission: '20% for 3 months.',
      offer: '50% off Pro',
    })
    expect(program).toBe(
      "If it fits your readers, Formstep's affiliate program pays 20% for 3 months. You can join at https://formstep.affonso.io. Someone who signs up through your link gets 50% off Pro."
    )
    expect(messageAsSent('Thanks.  ', program)).toBe(`Thanks.\n\n${program}`)
    expect(messageAsSent('Thanks.', null)).toBe('Thanks.')
  })

  it('keeps two first messages of the guide’s shape apart, once the paragraphs copied from the guide are left out', () => {
    const other = [
      'Hi,',
      'Your roundup of Typeform alternatives for small agencies caught my attention, especially the part about tools that handle file uploads.',
      "I'm building Formstep, a tool that helps businesses collect client details, documents, signatures and payments through forms or a single link. It also chases missing answers, so there's less manual follow-up.",
      'You mention that most tools stop at the form and leave the documents to email. That is the gap Formstep fills.',
      'Would you consider adding it to the list, maybe as an option for agencies that also need signatures?',
      "Here's the website if you'd like to take a look: https://formstep.io",
      "We also have an affiliate program if that's something you're interested in. It offers commissions on referred customers: https://formstep.affonso.io",
      "No worries if it's not a fit. Just let me know, and I won't follow up.",
      'Best,',
    ].join('\n\n')
    const carried = [mention.signupUrl, ...paragraphsFromGuide(other, EXAMPLE)]
    expect(paragraphsFromGuide(other, EXAMPLE)).toContain('Best,')
    expect(tooLikeEarlier(other, [EXAMPLE], carried)).toBe(false)
  })

  // Two first messages as Stepradar's own guide shapes them: short, with its fixed lines word for word.
  const short = (page: string, pageUrl: string, fits: string) =>
    [
      'Hi,',
      `I'm building Formstep, and I'd like to suggest it for your ${page}: ${pageUrl}`,
      fits,
      "Would you be open to adding it? I'm happy to send a short overview: https://formstep.io",
      "We also have an affiliate program if that's something you're interested in: https://formstep.affonso.io",
      "If someone else looks after this page, could you forward this to them? And if it's not a fit, just let me know.",
      'Best,',
    ].join('\n\n')
  const intake = short(
    'list "Client Intake Software for Professional Services"',
    'https://intake.example/client-intake',
    'It collects client details, documents and signatures through one link, and follows up until everything is in. I think it fits under "Intake and collection tools", next to Superdocu.'
  )
  const documents = short(
    'comparison "Best Document Collection Tools for Accountants"',
    'https://documents.example/tools',
    'It sends each client a personalized form for their W-2s and 1099s, and reminds them until the files are in. It could be the sixth entry in your tool comparison.'
  )

  it('passes a short message that links the editor’s own page, and no other site’s', () => {
    expect(backlinkMessageProblems(intake, sponsorUrl, mention, 'https://intake.example/client-intake')).toEqual([])
    expect(backlinkMessageProblems(intake, sponsorUrl, mention, 'https://documents.example/tools')).toHaveLength(1)
    expect(closingProblems(intake)).toEqual([])
    expect(writingTells(intake, [])).toEqual([])
  })

  it('keeps two short messages apart by what each says of its page, not by the guide’s fixed lines', () => {
    const guide = DEFAULT_WRITING_GUIDES.backlink_request
    const carried = paragraphsFromGuide(documents, guide)
    expect(carried).toHaveLength(3)
    expect(tooLikeEarlier(documents, [intake], carried)).toBe(false)
    expect(tooLikeEarlier(intake.replace('Professional Services', 'Law Firms'), [intake], paragraphsFromGuide(intake, guide))).toBe(true)
  })

  it('reads a commission only where the program is named, never a figure from the page', () => {
    const text = `${EXAMPLE.replace('onboarding checklist', '30-day onboarding checklist')}`
    expect(backlinkMessageProblems(text, sponsorUrl, mention, null)).toEqual([])
  })

  it('opens the next message once the oldest of the week’s budget is seven days old', () => {
    const now = 100 * DAY_MS
    expect(nextMessageAt([now - DAY_MS, now - 2 * DAY_MS], now)).toBeNull()
    const week = Array.from({ length: BACKLINK_MESSAGES_PER_WEEK }, (_, index) => now - (index + 1) * 3_600_000)
    expect(nextMessageAt(week, now)).toBe(now - BACKLINK_MESSAGES_PER_WEEK * 3_600_000 + 7 * DAY_MS)
  })

  it('writes again a message too close to an earlier one', () => {
    const earlier = 'Hi, I read your list of client portals and think Formstep could sit under document requests.'
    expect(tooLikeEarlier(earlier.replace('client portals', 'intake tools'), [earlier], [])).toBe(true)
    expect(tooLikeEarlier('Your guide to onboarding bookkeeping clients has a step on collecting documents.', [earlier], [])).toBe(false)
    // What every message carries as written makes no two alike.
    const commission = 'Our affiliate program pays 20% of each payment for months 1 to 3, then 40% up to month 12.'
    const a = `Your list of client portals could take Formstep under document requests. ${commission}`
    const b = `Your onboarding guide has a step where Formstep collects the documents. ${commission}`
    expect(tooLikeEarlier(b, [a], [commission])).toBe(false)
  })
})
