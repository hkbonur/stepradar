import { describe, expect, it } from 'vitest'
import { identityProblems, proposalProblems, takenHandleProblem } from './account-setup'

const N8N = { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' as const }

const IDENTITY = {
  platform: 'reddit' as const,
  handle: 'nora_notes',
}

const PROPOSAL = {
  niche: 'Notion for freelancers, for freelance designers',
  tone: 'Warm and direct. Nora shows before she tells.',
  affiliationLine: "I'm building Formstep, so take this with salt.",
}

describe('identityProblems', () => {
  it('has none for an account its platform would know', () => {
    expect(identityProblems(IDENTITY)).toEqual([])
    expect(takenHandleProblem(IDENTITY, [{ platform: 'reddit', handle: 'ada_automates' }])).toBeNull()
    // The same handle on another platform is another account.
    expect(takenHandleProblem(IDENTITY, [{ platform: 'forum', forum: N8N, handle: 'nora_notes' }])).toBeNull()
  })

  it("names a taken handle, in any case, or one its platform does not allow, in the platform's own rule", () => {
    expect(takenHandleProblem(IDENTITY, [{ platform: 'reddit', handle: 'Nora_Notes' }])).toBe('The Reddit handle nora_notes is taken.')
    expect(identityProblems({ ...IDENTITY, handle: 'no' })).toEqual(['Reddit handles are 3 to 20 letters, digits, dashes or underscores.'])
  })

  it('takes a handle once per forum: the same username on two forums is two accounts', () => {
    const n8n = { platform: 'forum' as const, forum: N8N }
    const zapier = {
      platform: 'forum' as const,
      forum: { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' as const },
    }
    const forumAccount = { ...IDENTITY, ...n8n, handle: 'Nora Notes' }
    expect(identityProblems(forumAccount)).toEqual([])
    expect(takenHandleProblem(forumAccount, [{ ...zapier, handle: 'nora notes' }])).toBeNull()
    expect(takenHandleProblem(forumAccount, [{ ...n8n, handle: 'nora notes' }])).toBe('The n8n Community handle Nora Notes is taken.')
    expect(identityProblems({ ...forumAccount, handle: '@nora' })).toEqual(['Forum handles are 2 to 60 characters, with no @ or slash.'])
  })
})

describe('proposalProblems', () => {
  it('has none for a full proposal', () => {
    expect(proposalProblems(PROPOSAL, 'Formstep')).toEqual([])
  })

  it('asks for every empty field', () => {
    expect(proposalProblems({ niche: ' ', tone: '', affiliationLine: 'I build it.' }, 'Formstep')).toHaveLength(3)
  })
})
