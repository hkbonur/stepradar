import { describe, expect, it } from 'vitest'
import { inboxText, type InboxText } from '../src/inbox'

const ONUR = { platform: 'reddit', handle: 'onur' } as const

describe('inboxText', () => {
  it('lists the blockers first, then what waits with the ids a tool acts on', () => {
    const inbox: InboxText = {
      blockers: [{ title: 'Claude Code is not listening', text: 'Run this in Claude Code:', command: '/stepradar:listen' }],
      items: [
        {
          kind: 'reply',
          id: 'r1',
          account: ONUR,
          place: 'r/n8n',
          community: 'n8n',
          title: 'Which form tool?',
          summary: 'It names a free path first.',
        },
        {
          kind: 'comment',
          id: 'c1',
          account: ONUR,
          place: 'Reddit',
          community: null,
          title: 'Which queue?',
          summary: null,
          answer: 'draft',
        },
        {
          kind: 'switcher',
          id: 's1',
          account: ONUR,
          place: 'r/n8n',
          community: 'n8n',
          title: 'u/dana is stuck with Typeform',
          summary: 'the limits',
        },
        // Found in a competitor community, by no account (ADR 0011).
        {
          kind: 'switcher',
          id: 's2',
          account: null,
          place: 'Jotform answers',
          community: null,
          title: 'priya is stuck with Jotform',
          summary: 'answers',
        },
      ],
    }
    expect(inboxText(inbox)).toBe(
      [
        'Blockers, only the operator can clear them:',
        '- Claude Code is not listening: Run this in Claude Code: /stepradar:listen',
        '',
        'Waiting for the operator: 4',
        '- r1 · Reply draft · u/onur in r/n8n: "Which form tool?"; It names a free path first.',
        '- c1 · Comment · u/onur: "Which queue?"; answer drafted',
        '- s1 · Switcher · u/onur in r/n8n: u/dana is stuck with Typeform; the limits',
        '- s2 · Switcher · on Jotform answers: priya is stuck with Jotform; answers',
      ].join('\n')
    )
  })

  it('says when nothing waits', () => {
    expect(inboxText({ blockers: [], items: [] })).toBe('Nothing waits on the operator.')
  })
})
