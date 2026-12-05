import { describe, expect, it } from 'vitest'
import { dailySummaryText, inboxText, type InboxText } from '../src/inbox'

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
        // A backlink is the workspace's, by no account (ADR 0014).
        {
          kind: 'backlink',
          id: 'b1',
          account: null,
          place: 'zapier.com',
          community: null,
          title: 'The best online form builders',
          summary: 'List of tools: teams choosing a form builder',
        },
      ],
    }
    expect(inboxText(inbox)).toBe(
      [
        'Blockers, only the operator can clear them:',
        '- Claude Code is not listening: Run this in Claude Code: /stepradar:listen',
        '',
        'Waiting for the operator: 5',
        '- r1 · Reply draft · u/onur in r/n8n: "Which form tool?"; It names a free path first.',
        '- c1 · Comment · u/onur: "Which queue?"; answer drafted',
        '- s1 · Switcher · u/onur in r/n8n: u/dana is stuck with Typeform; the limits',
        '- s2 · Switcher · on Jotform answers: priya is stuck with Jotform; answers',
        '- b1 · Backlink · on zapier.com: The best online form builders; List of tools: teams choosing a form builder',
      ].join('\n')
    )
  })

  it('says when nothing waits', () => {
    expect(inboxText({ blockers: [], items: [] })).toBe('Nothing waits on the operator.')
  })
})

describe('dailySummaryText', () => {
  const END = Date.UTC(2026, 10, 28)
  const reply = {
    kind: 'reply',
    id: 'r1',
    account: ONUR,
    place: 'r/n8n',
    community: 'n8n',
    title: 'Which form tool?',
    summary: 'It answers.',
  } as const

  it('says how much waits and goes stale today, then the inbox and where to go through it', () => {
    const text = dailySummaryText({
      blockers: [],
      items: [
        { ...reply, staleAt: END - 3_600_000 },
        { ...reply, id: 'r2', staleAt: END + 3_600_000 },
        // Stale already: it waits, but no longer goes stale today.
        { ...reply, id: 'r3', staleAt: END - 20 * 3_600_000 },
      ],
      now: END - 10 * 3_600_000,
      endOfDay: END,
    })
    expect(text).toContain('3 wait on you; 1 goes stale today.')
    expect(text).toContain('- r1 · Reply draft · u/onur in r/n8n: "Which form tool?"; It answers.')
    expect(text).toContain('/stepradar:inbox')
  })

  it('says nothing waits, and no more, on a quiet day', () => {
    expect(
      dailySummaryText({ blockers: [], items: [], now: END - 1, endOfDay: END })
        .split('\n')
        .at(-1)
    ).toBe('Nothing waits on you today.')
  })
})
