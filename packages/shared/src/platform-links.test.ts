import { describe, expect, it } from 'vitest'
import type { Forum } from './forums'
import { parsePostedLink, profileEditLink } from './platform-links'

const N8N: Forum = { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' }
const ZAPIER: Forum = { origin: 'https://community.zapier.com', name: 'Zapier Community', software: 'other' }

describe('reading a link on each platform', () => {
  it("reads the id an item has on each platform, a Reddit comment's rather than its post's", () => {
    expect(
      parsePostedLink({ platform: 'linkedin' }, 'https://www.linkedin.com/posts/dana-ruiz_retries-activity-7123456789-abcd')
    ).toMatchObject({ externalId: 'urn:li:activity:7123456789' })
    expect(parsePostedLink({ platform: 'linkedin' }, 'https://www.linkedin.com/feed/update/urn:li:activity:7123456789/')).toMatchObject({
      externalId: 'urn:li:activity:7123456789',
    })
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
  it("reads the id of the operator's own post or reply on each platform, a Reddit comment by its fullname", () => {
    expect(parsePostedLink({ platform: 'x' }, 'https://x.com/ada/status/42')).toEqual({
      kind: 'link',
      url: 'https://x.com/ada/status/42',
      externalId: '42',
    })
    expect(parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/def456/')).toMatchObject({
      externalId: 't1_def456',
    })
    expect(parsePostedLink({ platform: 'reddit' }, 'https://www.reddit.com/r/n8n/comments/abc123/webhook_retries/')).toMatchObject({
      externalId: 't3_abc123',
    })
    expect(parsePostedLink({ platform: 'hackernews' }, 'https://news.ycombinator.com/item?id=41')).toMatchObject({ externalId: '41' })
    expect(parsePostedLink({ platform: 'x' }, ' https://twitter.com/ada/status/42?s=20 ')).toMatchObject({ externalId: '42' })
    expect(parsePostedLink({ platform: 'x' }, 'https://www.x.com/ada/status/42/')).toMatchObject({ externalId: '42' })
    expect(parsePostedLink({ platform: 'x' }, '  ')).toEqual({ kind: 'none' })
    for (const other of [
      'https://x.com/ada_automates',
      'https://example.com/ada/status/42',
      'x.com/ada/status/42',
      'https://x.com/ada/status/42abc',
    ])
      expect(parsePostedLink({ platform: 'x' }, other).kind).toBe('invalid')
    expect(parsePostedLink({ platform: 'hackernews' }, 'https://x.com/ada/status/42')).toEqual({
      kind: 'invalid',
      problem: 'That is no link to your item on Hacker News.',
    })
  })
})

describe('profileEditLink', () => {
  it("opens where the operator edits the account's profile, and knows none on a forum Stepradar cannot read", () => {
    expect(profileEditLink({ platform: 'x' }, 'ada')).toBe('https://x.com/settings/profile')
    expect(profileEditLink({ platform: 'hackernews' }, 'ada')).toBe('https://news.ycombinator.com/user?id=ada')
    expect(profileEditLink({ platform: 'forum', forum: N8N }, 'Ada Lovelace')).toBe(
      'https://community.n8n.io/u/Ada%20Lovelace/preferences/profile'
    )
    expect(profileEditLink({ platform: 'forum', forum: ZAPIER }, 'ada')).toBeNull()
  })
})
