/**
 * Google's AI Overview as a signed-out visitor sees it, read inside the
 * incognito tab (background.ts runs this with
 * `chrome.scripting.executeScript`), as google-page.ts reads the results.
 * Chrome sends only the function's source into the tab, so it uses nothing
 * from outside its own body.
 *
 * Read off google.com in a fresh, signed-out Chrome on 2026-12-05 (ADR 0015,
 * amendment of that day): the AI Overview is one
 * `[data-scope-id="turn"][data-aioc]`, hidden from the start, then streamed
 * in over a second or so, minimized window or not; its Good response button
 * shows once it is all written. Its answer is under
 * `[data-container-id="main-col"]`, with a chip after a passage naming the
 * site it cites (`a.PMDqCb`, the site's name in its `aria-label`), links in
 * the text (`a.gQWhZ`, their words the page's title), cards quoting a cited
 * page over its site's name (`a.q0II1b`) and videos' cards; what Google
 * leaves out of a copy of the answer is marked `data-ignore-copy`. Beside it
 * a list of the sources (`a.vIWmYe`, the page's title in its `aria-label`)
 * shows three; Show all, which opens the rest, did not open on a script's
 * click. Every link is Google's `/goto`. A question Google shows none for
 * has no such element at all.
 */

/** A page the AI Overview cites, by the title it shows for it, with its link (`/goto`, signed out). */
interface AiCitationSeen {
  title: string
  href: string
}

export type AiOverviewPage =
  // No AI Overview on the page, yet or at all: the worker waits a little before it takes it as none.
  | { kind: 'none' }
  // Google put one on the page and has not finished writing it.
  | { kind: 'writing' }
  | { kind: 'shown'; text: string; citations: AiCitationSeen[] }

/**
 * The AI Overview on the results page, once written: its answer's text
 * without what it shows beside it, and every page it links, once each, in
 * the order it first links them.
 */
export function readAiOverview(): AiOverviewPage {
  const turn = document.querySelector<HTMLElement>('[data-scope-id="turn"][data-aioc]')
  if (turn === null) return { kind: 'none' }
  const main = turn.querySelector<HTMLElement>('[data-container-id="main-col"]')
  // Hidden until Google starts it (its innerText then its scripts' text), then streamed in over a second or so: its Good response button shows once the last of it is written (read with `hl=en`).
  const finished =
    turn.checkVisibility() &&
    turn.querySelector('a[href]') !== null &&
    [...turn.querySelectorAll<HTMLElement>('[role="button"], button')].some(
      (button) => /^good response$/i.test(button.getAttribute('aria-label') ?? button.innerText.trim()) && button.checkVisibility()
    )
  if (main === null || !finished) return { kind: 'writing' }

  // Read before the chips and quote cards are hidden below. The title a link shows, best first: a source's page title, a link's words, a chip's site name, then a quote's first line.
  const rank = (link: HTMLAnchorElement): [number, string] => {
    const label = link.getAttribute('aria-label')?.trim() ?? ''
    const words = (link.innerText.split('\n').find((line) => line.trim() !== '') ?? '').replace(/\s+/g, ' ').trim()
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
  // What the AI Overview shows beside its words, which the answer itself may not say: what Google leaves out when its
  // answer is copied (a video's card, the site name beside a chip) or marks to skip when highlighting (a highlighted
  // passage's screen-reader marks), the chips naming the site a passage cites, and cards quoting a cited page over its site's name.
  const beside = [
    ...main.querySelectorAll<HTMLElement>('[data-ignore-copy], [data-skip-highlighting], .NMq1me'),
    ...[...main.querySelectorAll<HTMLElement>('a.q0II1b')].map((quote) => quote.closest<HTMLElement>('[role="listitem"]') ?? quote),
  ]
  for (const element of beside) element.style.display = 'none'
  const text = main.innerText
    .replace(/\u2060/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n')
  return { kind: 'shown', text, citations }
}
