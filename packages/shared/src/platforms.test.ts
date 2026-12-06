import { describe, expect, it } from 'vitest'
import { PLATFORM_HANDLES, bareHandle, handleOf } from './platforms'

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
