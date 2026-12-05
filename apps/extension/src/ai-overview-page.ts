/**
 * Google's AI Overview as a signed-out visitor sees it, read inside the
 * incognito tab (background.ts runs this with
 * `chrome.scripting.executeScript`), as google-page.ts reads the results.
 * Chrome sends only the function's source into the tab, so it uses nothing
 * from outside its own body.
 *
 * Read off google.com in a fresh, signed-out Chrome on 2026-12-05 (ADR 0015,
 * amendment of that day): the AI Overview is one
 * `[data-scope-id="turn"][data-aioc]`, there hidden from the start and drawn
 * within a few seconds, minimized window or not. Its answer is under
 * `[data-container-id="main-col"]`, with a chip after a passage naming the
 * site it cites (`a.PMDqCb`, the site's name in its `aria-label`), links in
 * the text (`a.gQWhZ`, their words the page's title) and quotes
 * (`a.q0II1b`). Beside it a list of the sources (`a.vIWmYe`, the page's
 * title in its `aria-label`) shows three; Show all, which opens the rest,
 * did not open on a script's click. Every link is Google's `/goto`. A
 * question Google shows none for has no such element at all.
 */

/** A page the AI Overview cites, by the title it shows for it, with its link (`/goto`, signed out). */
interface AiCitationSeen {
  title: string
  href: string
}

export type AiOverviewPage =
  // No AI Overview on the page, yet or at all: the worker waits a little before it takes it as none.
  | { kind: 'none' }
  // Google put one on the page and has not drawn it yet.
  | { kind: 'drawing' }
  | { kind: 'shown'; text: string; citations: AiCitationSeen[] }

/**
 * The AI Overview on the results page, once drawn: its answer's text without
 * the citation chips, and every page it links, once each, in the order it
 * first links them.
 */
export function readAiOverview(): AiOverviewPage {
  const turn = document.querySelector<HTMLElement>('[data-scope-id="turn"][data-aioc]')
  if (turn === null) return { kind: 'none' }
  const main = turn.querySelector<HTMLElement>('[data-container-id="main-col"]')
  // Until it is drawn it is hidden, and its innerText is the text of its scripts.
  if (main === null || !turn.checkVisibility() || turn.querySelector('a[href]') === null) return { kind: 'drawing' }

  // A chip shows the cited site's name, which the answer itself may not say: it is no part of the text.
  for (const chip of main.querySelectorAll('a.PMDqCb')) {
    const shown = chip.closest<HTMLElement>('.NMq1me')
    if (shown !== null) shown.style.display = 'none'
  }
  // Marks around a highlighted passage, for screen readers.
  for (const mark of main.querySelectorAll<HTMLElement>('span')) {
    if (/^\s*\[Highlight (?:start|end)\]\s*$/.test(mark.textContent ?? '')) mark.style.display = 'none'
  }
  const text = main.innerText
    .replace(/⁠/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n')

  // The title a link shows, best first: a source's page title, a link's words, then a chip's site name, then a quote.
  const rank = (link: HTMLAnchorElement): [number, string] => {
    const label = link.getAttribute('aria-label')?.trim() ?? ''
    const words = link.innerText.replace(/\s+/g, ' ').trim()
    if (link.classList.contains('vIWmYe')) return [0, label || words]
    if (link.classList.contains('gQWhZ')) return [1, words || label]
    if (link.classList.contains('PMDqCb')) return [2, label]
    return [3, (label || words).slice(0, 160)]
  }
  const found = new Map<string, { rank: number; title: string }>()
  for (const link of turn.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const { hostname, pathname } = new URL(link.href)
    // Google's own pages (its help, a related search) are no citation; a cited page's link is /goto.
    if (/(?:^|\.)google\.[a-z.]+$/.test(hostname) && pathname !== '/goto') continue
    const [linkRank, title] = rank(link)
    const known = found.get(link.href)
    if (title === '') {
      if (known === undefined) found.set(link.href, { rank: 4, title: '' })
      continue
    }
    if (known === undefined || linkRank < known.rank) found.set(link.href, { rank: linkRank, title })
  }
  const citations = [...found].map(([href, { title }]) => ({ title, href }))
  return { kind: 'shown', text, citations }
}
