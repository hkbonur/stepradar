import { describe, expect, it } from 'vitest'
import { ADD_ACCOUNT_STEPS, SETUP_STEPS, currentStep, stepAfter, stepBefore, stepState, type SetupFacts } from './setup-step'

const NOTHING: SetupFacts = { product: false, sessionSeen: false, extensionSeen: false, account: null }
const CONNECTED: SetupFacts = { ...NOTHING, product: true, sessionSeen: true, extensionSeen: true }
const REDDIT = { platform: 'reddit' as const, listensIn: 0, listened: false }

describe('the setup step', () => {
  it('opens on Claude Code, then the product, so the product step can ask it for proposals', () => {
    expect(currentStep(SETUP_STEPS, NOTHING, [])).toBe('session')
    expect(currentStep(SETUP_STEPS, { ...NOTHING, sessionSeen: true }, [])).toBe('product')
  })

  it('waits on Claude Code until a session was seen, or the operator skipped it', () => {
    expect(currentStep(SETUP_STEPS, NOTHING, ['session'])).toBe('product')
    const product = { ...NOTHING, product: true }
    expect(currentStep(SETUP_STEPS, product, [])).toBe('session')
    expect(currentStep(SETUP_STEPS, product, ['session'])).toBe('extension')
    expect(stepState('session', product, ['session'])).toBe('skipped')
    expect(stepState('session', { ...product, sessionSeen: true }, ['session'])).toBe('done')
  })

  it('waits on the extension while Reddit is planned, and not for an operator who only uses forums', () => {
    const session = { ...NOTHING, product: true, sessionSeen: true }
    expect(currentStep(SETUP_STEPS, session, [])).toBe('extension')
    expect(currentStep(SETUP_STEPS, session, ['extension'])).toBe('account')
    expect(currentStep(SETUP_STEPS, { ...session, account: REDDIT }, [])).toBe('extension')
    expect(stepState('extension', { ...session, account: { ...REDDIT, platform: 'forum' } }, [])).toBe('skipped')
  })

  it('asks for the account, then its subreddits on Reddit, then a first listen', () => {
    expect(currentStep(SETUP_STEPS, CONNECTED, [])).toBe('account')
    expect(currentStep(SETUP_STEPS, { ...CONNECTED, account: REDDIT }, [])).toBe('listensWhere')
    expect(currentStep(SETUP_STEPS, { ...CONNECTED, account: { ...REDDIT, listensIn: 2 } }, [])).toBe('firstListen')
    expect(currentStep(SETUP_STEPS, { ...CONNECTED, account: { ...REDDIT, platform: 'forum' } }, [])).toBe('firstListen')
  })

  it('stays on the first listen once every step is done', () => {
    const done = { ...CONNECTED, account: { ...REDDIT, listensIn: 2, listened: true } }
    expect(SETUP_STEPS.map((step) => stepState(step, done, []))).toEqual(SETUP_STEPS.map(() => 'done'))
    expect(currentStep(SETUP_STEPS, done, [])).toBe('firstListen')
  })

  it('runs only the account steps for Add account', () => {
    expect(currentStep(ADD_ACCOUNT_STEPS, { ...NOTHING, product: true }, [])).toBe('account')
    expect(currentStep(ADD_ACCOUNT_STEPS, { ...CONNECTED, account: REDDIT }, [])).toBe('listensWhere')
  })

  it('has Add account ask for the extension before a Reddit account’s subreddits while it was never seen', () => {
    const product = { ...NOTHING, product: true, sessionSeen: true }
    expect(currentStep(ADD_ACCOUNT_STEPS, { ...product, account: REDDIT }, [])).toBe('extension')
    expect(stepAfter(ADD_ACCOUNT_STEPS, 'account', { ...product, account: REDDIT }, [])).toBe('extension')
    // Connected already, or a forum account: straight on to where it listens.
    expect(stepAfter(ADD_ACCOUNT_STEPS, 'account', { ...CONNECTED, account: REDDIT }, [])).toBe('listensWhere')
    expect(stepAfter(ADD_ACCOUNT_STEPS, 'account', { ...product, account: { ...REDDIT, platform: 'forum' } }, [])).toBe('listensWhere')
    expect(stepAfter(ADD_ACCOUNT_STEPS, 'extension', { ...product, account: REDDIT }, ['extension'])).toBe('listensWhere')
    // Back passes over it the same way.
    expect(stepBefore(ADD_ACCOUNT_STEPS, 'listensWhere', { ...product, account: REDDIT }, [])).toBe('extension')
    expect(stepBefore(ADD_ACCOUNT_STEPS, 'listensWhere', { ...product, account: { ...REDDIT, platform: 'forum' } }, [])).toBe('account')
    expect(stepBefore(ADD_ACCOUNT_STEPS, 'account', { ...product, account: REDDIT }, [])).toBeUndefined()
  })

  it('opens every step of the first run in turn, the extension too once it is connected', () => {
    expect(stepAfter(SETUP_STEPS, 'session', CONNECTED, [])).toBe('product')
    expect(stepAfter(SETUP_STEPS, 'product', CONNECTED, [])).toBe('extension')
    expect(stepBefore(SETUP_STEPS, 'session', CONNECTED, [])).toBeUndefined()
    expect(stepAfter(SETUP_STEPS, 'firstListen', CONNECTED, [])).toBe('firstListen')
    expect(stepBefore(SETUP_STEPS, 'account', CONNECTED, [])).toBe('extension')
  })
})
