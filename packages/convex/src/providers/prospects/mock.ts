import type { ProspectProvider } from './types'

/**
 * The prospect asks in mock mode (ADR 0002): every page an organization's
 * own that fits, the general address the first one published, and an email
 * that keeps code's rules, the same every time.
 */
export const mockProspects: ProspectProvider = {
  name: 'mock',
  async proposeSegments(brief) {
    return [
      {
        who: 'Accounting firms with small teams',
        need: `They collect documents and signatures from every new client by email, which ${brief.sponsorName} turns into one form.`,
        language: 'en',
        country: 'us',
        searches: ['accounting firm new client onboarding', 'accounting firm client intake form'],
      },
    ]
  },
  async readPages(brief) {
    return brief.pages.map((page) => ({
      ownSite: true,
      name: new URL(page.url).hostname.replace(/^www\./, ''),
      does: 'A small firm that takes on new clients every month.',
      sellsRival: false,
      fit: 0.8,
      why: 'Its page asks new clients to send their documents by email.',
    }))
  },
  async pickContact(brief) {
    return { person: null, general: brief.addresses[0] ?? null }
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
