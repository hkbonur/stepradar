import { afterEach, describe, expect, it, vi } from 'vitest'
import { providersMode } from './env'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the providers mode', () => {
  it('reads the mode the deployment set', () => {
    vi.stubEnv('PROVIDERS_MODE', 'real')
    expect(providersMode()).toBe('real')
  })

  it('refuses to guess a mode the deployment never set, naming the variable', () => {
    vi.stubEnv('PROVIDERS_MODE', undefined)
    expect(() => providersMode()).toThrow('PROVIDERS_MODE is not set')
  })

  it('refuses a mode it does not know', () => {
    vi.stubEnv('PROVIDERS_MODE', 'live')
    expect(() => providersMode()).toThrow('PROVIDERS_MODE must be "mock" or "real", got "live"')
  })
})
