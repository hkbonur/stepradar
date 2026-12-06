import type { SegmentAngle } from '@stepradar/shared'
import type { ProspectProvider } from './types'

/**
 * The prospect asks in mock mode (ADR 0002): one segment an explorer, each
 * another kind, judged less likely in the order explored; every page an
 * organization's own that fits, with evidence the mock pages hold
 * (providers/backlinks/mock.ts `mockReadPage`), all kept by the judge; the
 * general address the first one published; and an email that keeps code's
 * rules, the same every time.
 */

const MOCK_WHO: Record<SegmentAngle, string> = {
  work: 'Accounting firms with small teams',
  rivals: 'Law firms that onboard clients by email',
  home: 'Property managers with tenant paperwork',
  narrow: 'Driving schools with enrollment forms',
}

export const mockProspects: ProspectProvider = {
  name: 'mock',
  async exploreSegments(brief) {
    return [
      {
        who: MOCK_WHO[brief.angle],
        need: `They collect documents and signatures from every new client by email, which ${brief.sponsorName} turns into one form.`,
        language: 'en',
        country: 'us',
        searches: ['new client onboarding documents', 'client intake form'],
        signs: ['A list of documents new clients send'],
        writeTo: 'The partner who onboards clients',
        approach: 'Open with the documents their page asks new clients to send.',
      },
    ]
  },
  async judgeSegments(brief) {
    return brief.candidates.map((_, candidate) => ({
      candidate,
      likelihood: Math.max(0, 0.9 - candidate * 0.1),
      why: 'They take on new clients every month and collect the same documents each time.',
    }))
  },
  async readPages(brief) {
    return brief.pages.map((page) => ({
      ownSite: true,
      name: new URL(page.url).hostname.replace(/^www\./, ''),
      does: 'A small firm that takes on new clients every month.',
      sellsRival: false,
      fit: 0.8,
      why: 'Its page asks new clients to send their documents by email.',
      evidence: 'We tested the tools teams use to collect what they need from clients.',
    }))
  },
  async judgeProspects(brief) {
    return brief.organizations.map((organization) => ({
      keep: true,
      fit: 0.8,
      why: organization.why,
      approach: 'Open with the documents their page asks for, and ask how they collect them today.',
    }))
  },
  async readPeople(brief) {
    return { people: [], general: brief.addresses[0] ?? null }
  },
  async writeMessage(brief) {
    const greeting = brief.person === null ? 'Hi,' : `Hi ${brief.person.name.split(' ')[0]},`
    return {
      subject: `Client documents at ${brief.organization.name}`,
      text: [
        greeting,
        `Your page asks new clients to send their documents by email. I'm building ${brief.sponsorName}, which collects them in one form instead: ${brief.sponsorUrl}`,
        'Would it be worth a short look?',
        "No worries if it's not a fit. Just let me know and I won't write again.",
        'Best,',
      ].join('\n\n'),
    }
  },
  async judgeMessage() {
    return { passes: true, fix: '' }
  },
}
