/**
 * Deployment configuration (ADR 0002). Every read is explicit: a missing value
 * that matters throws with the variable's name, never a silent default.
 */
export type ProvidersMode = 'mock' | 'real'

export function providersMode(): ProvidersMode {
  const mode = process.env.PROVIDERS_MODE
  if (mode === undefined) throw new Error('PROVIDERS_MODE is not set on this deployment: set it to "mock" or "real"')
  if (mode === 'mock' || mode === 'real') return mode
  throw new Error(`PROVIDERS_MODE must be "mock" or "real", got "${mode}"`)
}
