import { describe, expect, it } from 'vitest'
import {
  BACKLINK_OPT_OUT_LINE,
  backlinkMessageProblems,
  BACKLINK_MESSAGES_PER_WEEK,
  messageAsSent,
  nextMessageAt,
  programParagraph,
  tooLikeEarlier,
} from './backlink-message'
import { byBacklinkOrder, registrableDomain, trafficRankWords } from './backlink-pass'
import { DAY_MS } from './words'

describe('backlinks ranked by what was measured (ADR 0014, decision 3)', () => {
  it('ranks the domain a host is registered under, as Tranco does', () => {
    expect(registrableDomain('www.zapier.com')).toBe('zapier.com')
    expect(registrableDomain('blog.hubspot.com')).toBe('hubspot.com')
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

describe('a message to a backlink’s site (ADR 0014, decisions 5 and 8)', () => {
  const links = { sponsorUrl: 'https://formstep.io', signupUrl: 'https://formstep.affonso.io' }

  it('links only the sponsor’s site, and leaves the affiliate program and the opt-out line to code', () => {
    expect(backlinkMessageProblems('See https://formstep.io.', links)).toEqual([])
    expect(backlinkMessageProblems('See https://formstep.io/pricing', links)).toEqual([
      'Link only formstep.io; leave out https://formstep.io/pricing.',
    ])
    expect(backlinkMessageProblems('Our affiliate program pays well.', links)).toEqual([
      'Leave the affiliate program out: Stepradar adds it after your text, as the program states it.',
    ])
    expect(backlinkMessageProblems('Tell me if you would rather not hear from me.', links)).toEqual([
      'Leave out a line about not writing again: Stepradar adds its own at the end.',
    ])
    const program = programParagraph('Formstep', {
      url: 'https://formstep.affonso.io',
      commission: '20% for 3 months.',
      offer: '50% off Pro',
    })
    expect(program).toBe(
      "If it fits your readers, Formstep's affiliate program pays 20% for 3 months. You can join at https://formstep.affonso.io. Someone who signs up through your link gets 50% off Pro."
    )
    expect(messageAsSent('Hi.  ', program, true)).toBe(`Hi.\n\n${program}\n\n${BACKLINK_OPT_OUT_LINE}`)
    expect(messageAsSent('Hi.', null, true)).toBe(`Hi.\n\n${BACKLINK_OPT_OUT_LINE}`)
    // An answer to what the site wrote needs no line to say no.
    expect(messageAsSent('Thanks.', null, false)).toBe('Thanks.')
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
