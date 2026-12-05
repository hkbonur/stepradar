import type { RequestAnswer } from '@stepradar/shared'

/**
 * The extension's read of Google's AI Overview in mock mode (ADR 0002): for
 * every third question Google shows none, and the rest an AI Overview that
 * names the profile's competitors, the sponsor on every other one, citing a
 * list of tools and a Reddit thread. The same every time.
 */
export function mockAiOverviewAnswer(
  questions: readonly string[],
  sponsor: { name: string; competitors: readonly string[] }
): Extract<RequestAnswer, { kind: 'read_ai_overview' }> {
  return {
    kind: 'read_ai_overview',
    questions: questions.map((question, index) => {
      if (index % 3 === 2) return { question, overview: null }
      const named = [...sponsor.competitors.slice(0, 2), ...(index % 2 === 0 ? [] : [sponsor.name])]
      const tools = named.length === 0 ? 'a few tools' : named.join(', ')
      return {
        question,
        overview: {
          text: `For "${question}", people most often pick ${tools}. Each covers the basics; they differ in price and in the tools they connect to.`,
          citations: [
            { title: `The best tools for ${question}`, link: { kind: 'resolved', url: `https://tools-${index + 1}.example/best-tools` } },
            { title: question, link: { kind: 'resolved', url: `https://www.reddit.com/r/example/comments/mock${index + 1}/` } },
          ],
        },
      }
    }),
  }
}
