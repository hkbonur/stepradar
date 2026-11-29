import { describe, expect, it } from 'vitest'
import { PLATFORM_HANDLES, bareHandle, handleOf, xLength } from './platforms'
import { replyProblems } from './replies'

describe('handleOf', () => {
  it('writes a handle the way its platform does', () => {
    expect(handleOf({ platform: 'reddit', handle: 'ada_builds' })).toBe('u/ada_builds')
    expect(handleOf({ platform: 'forum', handle: 'ada_builds' })).toBe('@ada_builds')
  })
})

describe('PLATFORM_HANDLES', () => {
  it('holds each platform to its own handle rules', () => {
    expect(PLATFORM_HANDLES.reddit.pattern.test('ab')).toBe(false)
    expect(PLATFORM_HANDLES.reddit.pattern.test('Ada_Builds')).toBe(true)
    expect(PLATFORM_HANDLES.forum.pattern.test('Ada Lovelace')).toBe(true)
    expect(PLATFORM_HANDLES.forum.pattern.test('@ada')).toBe(false)
  })
})

describe('bareHandle', () => {
  it("drops the prefix the account's own platform writes, and only that one", () => {
    expect(bareHandle(' @ada_builds ', 'forum')).toBe('ada_builds')
    expect(bareHandle('u/Ada_Builds', 'reddit')).toBe('Ada_Builds')
    expect(bareHandle('@ada', 'reddit')).toBe('@ada')
  })
})

describe('X and LinkedIn accounts (ADR 0013)', () => {
  it('takes a LinkedIn profile as its slug, typed, prefixed or pasted as a link', () => {
    expect(bareHandle('in/ada-lind', 'linkedin')).toBe('ada-lind')
    expect(bareHandle('https://www.linkedin.com/in/ada-lind/', 'linkedin')).toBe('ada-lind')
    expect(bareHandle('@ada_builds', 'x')).toBe('ada_builds')
    expect(handleOf({ platform: 'linkedin', handle: 'ada-lind' })).toBe('in/ada-lind')
  })

  it('counts a reply on X the way X does, a link as 23, and refuses one past 280', () => {
    expect(xLength(`See ${'https://example.com/'.padEnd(80, 'a')}`)).toBe(27)
    expect(replyProblems('a'.repeat(281), 'x')).toEqual(['A reply on X is at most 280 characters; this one is 281.'])
    expect(replyProblems(`${'a'.repeat(250)} https://formstep.io/a-very-long-link-that-x-shortens`, 'x')).toEqual([])
    expect(replyProblems('a'.repeat(1251), 'linkedin')).toHaveLength(1)
  })
})
