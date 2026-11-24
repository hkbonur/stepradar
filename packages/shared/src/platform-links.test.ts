import { describe, expect, it } from 'vitest'
import type { Forum } from './forums'
import { parsePostedLink, profileEditLink } from './platform-links'

const N8N: Forum = { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' }
const ZAPIER: Forum = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' }

describe('reading a link on each platform', () => {
  it("reads the id a Reddit item has, a comment's rather than its post's", () => {
    expect(
      parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/def456/?context=3')
    ).toMatchObject({ externalId: 't1_def456' })
    expect(parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/comment/def456/')).toMatchObject({
      externalId: 't1_def456',
    })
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

describe('profileEditLink', () => {
  it("opens where the operator edits the account's profile, and knows none on a forum Stepradar cannot read", () => {
    expect(profileEditLink({ platform: 'reddit' }, 'ada')).toBe('https://www.reddit.com/settings/profile')
    expect(profileEditLink({ platform: 'forum', forum: N8N }, 'Ada Lovelace')).toBe(
      'https://community.n8n.io/u/Ada%20Lovelace/preferences/profile'
    )
    expect(profileEditLink({ platform: 'forum', forum: ZAPIER }, 'ada')).toBeNull()
  })
})
