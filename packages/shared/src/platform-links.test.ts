import { describe, expect, it } from 'vitest'
import type { Forum } from './forums'
import { linkedinPostOf, parsePostedLink, profileLink, redditPostOf } from './platform-links'

const N8N: Forum = { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' }
const ZAPIER: Forum = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' }
const ZAPIER_INSIDED: Forum = { ...ZAPIER, software: 'insided' }

describe('reading a link on each platform', () => {
  it("reads the id a Reddit item has, a comment's rather than its post's", () => {
    expect(
      parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/def456/?context=3')
    ).toMatchObject({ externalId: 't1_def456' })
    expect(parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/comment/def456/')).toMatchObject({
      externalId: 't1_def456',
    })
  })

  it('reads the post a Reddit comment’s link is under, whatever its host', () => {
    expect(redditPostOf('https://www.reddit.com/r/n8n/comments/abc123/comment/def456/')).toBe('t3_abc123')
    expect(redditPostOf('https://old.reddit.com/r/n8n/comments/abc123/webhook_retries/def456/')).toBe('t3_abc123')
    expect(redditPostOf('https://community.n8n.io/t/webhook-retries/296315')).toBeNull()
  })

  it("reads a Discourse topic or a post in it on the account's forum, the topic's first post as the topic, and any page of other software", () => {
    const forum = { platform: 'forum', forum: N8N } as const
    expect(parsePostedLink(forum, 'https://community.n8n.io/t/webhook-retries/296315')).toMatchObject({ externalId: '296315' })
    expect(parsePostedLink(forum, 'https://community.n8n.io/t/webhook-retries/296315/1')).toMatchObject({ externalId: '296315' })
    expect(parsePostedLink(forum, 'https://community.n8n.io/t/webhook-retries/296315/4?u=ada')).toMatchObject({ externalId: '296315/4' })
    expect(parsePostedLink(forum, 'https://community.n8n.io/t/296315')).toMatchObject({ externalId: '296315' })
    expect(parsePostedLink(forum, 'https://community.n8n.io/t/296315/4')).toMatchObject({ externalId: '296315/4' })
    expect(parsePostedLink({ platform: 'forum', forum: ZAPIER }, 'https://community.zapier.com/how-do-i-3/form-retries-41/')).toMatchObject(
      { externalId: '/how-do-i-3/form-retries-41' }
    )
    for (const other of ['https://forum.example.com/t/webhook-retries/296315', 'https://community.n8n.io/latest', 'community.n8n.io/t/a/1'])
      expect(parsePostedLink(forum, other)).toEqual({ kind: 'invalid', problem: 'That is no link to your item on n8n Community.' })
  })
})

describe('reading a link on an inSided forum', () => {
  it('reads a topic by the id its slug ends in, and a reply in it by its postid', () => {
    const forum = { platform: 'forum', forum: ZAPIER_INSIDED } as const
    const topic = 'https://community.zapier.com/troubleshooting-99/why-is-my-friend-missing-stripe-fields-54071'
    expect(parsePostedLink(forum, topic)).toMatchObject({ externalId: '54071' })
    expect(parsePostedLink(forum, `${topic}?postid=206782#post206782`)).toMatchObject({ externalId: '54071/206782' })
    for (const other of [
      'https://community.zapier.com/how-do-i-3',
      'https://community.zapier.com/members/ada-72672',
      `https://example.com/a-1/b-2`,
    ])
      expect(parsePostedLink(forum, other).kind).toBe('invalid')
  })
})

describe('parsePostedLink', () => {
  it("reads the id of the operator's own post or reply on Reddit, a comment by its fullname", () => {
    expect(parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/def456/')).toEqual({
      kind: 'link',
      url: 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/def456/',
      externalId: 't1_def456',
    })
    expect(parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/')).toMatchObject({
      externalId: 't3_abc123',
    })
    expect(parsePostedLink({ platform: 'reddit' }, ' https://old.reddit.com/r/n8n/comments/abc123/ ')).toMatchObject({
      externalId: 't3_abc123',
    })
    expect(parsePostedLink({ platform: 'reddit' }, '  ')).toEqual({ kind: 'none' })
    for (const other of [
      'https://www.reddit.com/user/ada_automates',
      'https://example.com/r/n8n/comments/abc123/',
      'reddit.com/r/n8n/comments/abc123/',
      'https://www.reddit.com/r/n8n/comments/ABC123/',
    ])
      expect(parsePostedLink({ platform: 'reddit' }, other).kind).toBe('invalid')
    expect(parsePostedLink({ platform: 'reddit' }, 'https://community.n8n.io/t/webhook-retries/296315')).toEqual({
      kind: 'invalid',
      problem: 'That is no link to your item on Reddit.',
    })
  })
})

describe('links on X and LinkedIn (ADR 0013)', () => {
  it('names a post on X by its status id, on x.com or twitter.com', () => {
    expect(parsePostedLink({ platform: 'x' }, 'https://x.com/ada_builds/status/2125643364414488587?s=20')).toEqual({
      kind: 'link',
      url: 'https://x.com/ada_builds/status/2125643364414488587?s=20',
      externalId: '2125643364414488587',
    })
    expect(parsePostedLink({ platform: 'x' }, 'https://twitter.com/ada_builds/status/42')).toMatchObject({ externalId: '42' })
    expect(parsePostedLink({ platform: 'x' }, 'https://x.com/ada_builds')).toMatchObject({ kind: 'invalid' })
  })

  it('names a LinkedIn post by its urn, from its feed link or its public one', () => {
    expect(linkedinPostOf('https://www.linkedin.com/feed/update/urn:li:share:7531409129840062521/')).toBe(
      'urn:li:share:7531409129840062521'
    )
    expect(linkedinPostOf('https://www.linkedin.com/posts/ada-lind_forms-intake-activity-7531409129840062521-AbCd')).toBe(
      'urn:li:activity:7531409129840062521'
    )
    expect(parsePostedLink({ platform: 'linkedin' }, 'https://www.linkedin.com/in/ada-lind/')).toMatchObject({ kind: 'invalid' })
  })

  it('links someone’s page: an X handle, a LinkedIn person or company page', () => {
    expect(profileLink({ platform: 'x' }, 'mara_builds')).toBe('https://x.com/mara_builds')
    expect(profileLink({ platform: 'linkedin' }, 'nora-ops-12ab')).toBe('https://www.linkedin.com/in/nora-ops-12ab/')
    expect(profileLink({ platform: 'linkedin' }, 'company/acme-forms')).toBe('https://www.linkedin.com/company/acme-forms/')
  })
})
