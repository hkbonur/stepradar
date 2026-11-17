import { sponsorProblems, replyProblems } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import { mockLlm } from './mock'
import type { ReplyBrief } from './types'

const SPONSOR = 'Formstep'
const PITCH = 'Forms that workflows and AI agents send to one customer; the answers come back into the flow.'

const ACCOUNT = {
  name: 'Ada Automates',
  handle: 'ada_automates',
  platform: 'x' as const,
  placeName: 'X',
  niche: 'automation for small teams',
  tone: 'plain',
  bible: 'Ada says the point first.',
  pillars: ['n8n tutorials'],
}

describe('the mock reply writer', () => {
  /** A thread on X by `handle`, whose followers are its reach. */
  function thread(text: string, handle: string, reach: number): ReplyBrief['thread'] {
    return {
      url: `https://x.com/${handle}/status/1`,
      title: null,
      text,
      postedAt: 0,
      author: { handle, name: handle },
      reach,
      community: null,
    }
  }

  function replyBrief(overrides: Partial<ReplyBrief> = {}): ReplyBrief {
    return {
      account: { ...ACCOUNT, bible: '' },
      platform: 'x',
      origin: 'search',
      thread: thread('Politics aside, the new AI bill could change n8n for small shops.', 'kai', 25_800),
      pillar: 'n8n tutorials',
      sponsorName: SPONSOR,
      sponsorPitch: PITCH,
      affiliationLine: `I'm building ${SPONSOR}, so take this with salt.`,
      mayNameSponsor: true,
      names: null,
      community: null,
      operatorAsked: false,
      memory: { rules: ['Never reply to politics.'], facts: [] },
      voice: null,
      posted: { texts: [], editShare: null },
      discussion: null,
      problems: [],
      ...overrides,
    }
  }

  it('passes on a post its rule covers, and answers it when the operator asks', async () => {
    expect(await mockLlm.writeReply(replyBrief())).toEqual({ kind: 'skip', reason: 'My rule "Never reply to politics." covers this post.' })
    const asked = await mockLlm.writeReply(replyBrief({ operatorAsked: true }))
    expect(asked.kind).toBe('reply')
  })

  it("answers a mention by name, within X's rules, and the sponsor only when the operator asked", async () => {
    const mention = await mockLlm.writeReply(
      replyBrief({
        origin: 'mention',
        thread: thread('@ada_automates which form tool?', 'tom', 410),
      })
    )
    if (mention.kind !== 'reply') throw new Error('the mention was passed on')
    expect(mention.text).toMatch(/^Thanks for the mention, @tom!/)
    expect(replyProblems(mention.text, 'x')).toEqual([])

    const sponsored = replyBrief({
      thread: thread('Has anyone tried Formstep?', 'mira', 5_400),
    })
    const plain = await mockLlm.writeReply({ ...sponsored, mayNameSponsor: false })
    if (plain.kind !== 'reply') throw new Error('the post was passed on')
    expect(plain.text).not.toContain(SPONSOR)
    const answered = await mockLlm.writeReply(sponsored)
    if (answered.kind !== 'reply') throw new Error('the post naming the sponsor was passed on')
    expect(answered.text).toContain(`I'm building ${SPONSOR}, so take this with salt. ${SPONSOR} does that`)
  })

  it("answers a thread with its one tip, within X's rules", async () => {
    const write = async () => {
      const draft = await mockLlm.writeReply(replyBrief({ memory: { ...replyBrief().memory, rules: [] } }))
      if (draft.kind !== 'reply') throw new Error('the post was passed on')
      return draft.text
    }
    const text = await write()
    expect(replyProblems(text, 'x')).toEqual([])
    expect(text).toMatch(/^Been there\. /)
    expect(await write()).toBe(text)
  })
})

describe("the mock writer's product profile", () => {
  it('is made from the pitch, within the limits, and never names the sponsor as its own competitor', async () => {
    const profile = await mockLlm.proposeProfile({
      sponsorName: SPONSOR,
      sponsorUrl: 'https://formstep.io',
      sponsorPitch: PITCH,
      page: null,
    })
    expect(
      sponsorProblems({ sponsorName: SPONSOR, sponsorUrl: 'https://formstep.io', sponsorPitch: PITCH, sponsorProfile: profile })
    ).toEqual([])
    expect(profile.searchTerms.length).toBeGreaterThan(0)
    expect(profile.competitors).not.toContain(SPONSOR)
  })
})
