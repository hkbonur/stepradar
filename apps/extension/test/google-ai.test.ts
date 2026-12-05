import { checkRequestAnswer } from '@stepradar/shared'
import { describe, expect, it } from 'vitest'
import type { AiOverviewPage } from '../src/ai-overview-page'
import type { GoogleTab } from '../src/google'
import { WRITE_WAIT_MS, NONE_WAIT_MS, readAiOverviews } from '../src/google-ai'
import type { GooglePage } from '../src/google-page'

/**
 * An incognito tab on which each question's results page reads as `results`,
 * its AI Overview as the reads listed for it in turn (the last one again
 * once they run out), and whose /goto links redirect as listed.
 */
function fakeTab(
  overviews: AiOverviewPage[][],
  redirects: Record<string, string> = {},
  results: GooglePage = { kind: 'results', results: [] }
) {
  const opened: string[] = []
  const asked: string[] = []
  let reads: AiOverviewPage[] = []
  const tab: GoogleTab = {
    open: async (url) => {
      opened.push(url)
      reads = overviews.shift() ?? []
    },
    read: async () => results,
    readOverview: async () => (reads.length > 1 ? (reads.shift() as AiOverviewPage) : (reads[0] ?? { kind: 'none' })),
    rejectConsent: async () => true,
    resolve: async (href) => {
      asked.push(href)
      const url = redirects[href]
      return url === undefined ? { kind: 'none', why: 'Google answered its link with 200 and no redirect.' } : { kind: 'address', url }
    },
  }
  return { tab, opened, asked }
}

function pauses() {
  let waited = 0
  return { page: async () => {}, link: async () => {}, wait: async (ms: number) => void (waited += ms), waited: () => waited }
}

const shown = (text: string, citations: { title: string; href: string }[]): AiOverviewPage => ({ kind: 'shown', text, citations })

describe('readAiOverviews', () => {
  it('waits for each AI Overview to be written, and follows each page it cites once across the pass', async () => {
    const list = { title: 'Best form builders', href: 'https://www.google.com/goto?url=list' }
    const thread = { title: 'Form builder for n8n - Reddit', href: 'https://www.google.com/goto?url=thread' }
    const { tab, opened, asked } = fakeTab(
      [[{ kind: 'writing' }, { kind: 'writing' }, shown('Jotform and Formstep both do.', [list, thread])], [shown('Tally does.', [list])]],
      { [list.href]: 'https://lists.example/best-form-builders', [thread.href]: 'https://www.reddit.com/r/n8n/comments/abc/' }
    )
    const answer = await readAiOverviews({ questions: ['Which form tool for n8n?', 'A Typeform alternative?'] }, tab, pauses())
    expect(opened).toEqual([
      'https://www.google.com/search?q=Which%20form%20tool%20for%20n8n%3F&hl=en',
      'https://www.google.com/search?q=A%20Typeform%20alternative%3F&hl=en',
    ])
    expect(asked).toEqual([list.href, thread.href])
    expect(answer.questions).toEqual([
      {
        question: 'Which form tool for n8n?',
        overview: {
          text: 'Jotform and Formstep both do.',
          citations: [
            { title: 'Best form builders', link: { kind: 'resolved', url: 'https://lists.example/best-form-builders' } },
            { title: 'Form builder for n8n - Reddit', link: { kind: 'resolved', url: 'https://www.reddit.com/r/n8n/comments/abc/' } },
          ],
        },
      },
      {
        question: 'A Typeform alternative?',
        overview: {
          text: 'Tally does.',
          citations: [{ title: 'Best form builders', link: { kind: 'resolved', url: 'https://lists.example/best-form-builders' } }],
        },
      },
    ])
  })

  it('keeps no AI Overview as such once a while has passed with none, and says why a link was not followed', async () => {
    const lost = { title: '', href: 'https://www.google.com/goto?url=lost' }
    const { tab } = fakeTab([[{ kind: 'none' }], [{ kind: 'none' }, shown('Tally does.', [lost])]])
    const wait = pauses()
    const answer = await readAiOverviews({ questions: ['q1', 'q2'] }, tab, wait)
    expect(answer.questions[0]).toEqual({ question: 'q1', overview: null })
    // What the backend takes, as it checks the extension's answer.
    expect(checkRequestAnswer('read_ai_overview', answer).kind).toBe('valid')
    expect(answer.questions[1]?.overview?.citations).toEqual([
      {
        title: 'A page Google showed no title for',
        link: { kind: 'unresolved', why: 'Google answered its link with 200 and no redirect.' },
      },
    ])
    expect(wait.waited()).toBeGreaterThanOrEqual(NONE_WAIT_MS)
  })

  it('fails on an AI Overview never finished, on Google’s check, and on one with no text', async () => {
    await expect(readAiOverviews({ questions: ['q'] }, fakeTab([[{ kind: 'writing' }]]).tab, pauses())).rejects.toThrow(
      `Google’s AI Overview for "q" was not written out within ${WRITE_WAIT_MS / 1000} s.`
    )
    await expect(readAiOverviews({ questions: ['q'] }, fakeTab([[]], {}, { kind: 'check' }).tab, pauses())).rejects.toThrow(
      'Google asked to check this Chrome'
    )
    await expect(readAiOverviews({ questions: ['q'] }, fakeTab([[shown('', [])]]).tab, pauses())).rejects.toThrow('showed no text')
  })
})
