/**
 * What X's and LinkedIn's search pages show, read inside the site's own tab
 * (background.ts runs these with `chrome.scripting.executeScript`), as
 * page.ts reads old.reddit. Chrome sends only a function's source into the
 * tab, so each must use nothing from outside its own body: no imports, no
 * module constants, no helpers declared elsewhere. Types are erased and fine.
 *
 * Both sites draw their results with JavaScript after the page loads, so
 * each function waits up to `waitMs` for the first result to show. The
 * selectors were read off the live pages on 2026-11-27 (ADR 0013): they are
 * the sites' own test ids and ids, which outlast their class names, and
 * nothing here depends on the language the site is shown in.
 */

/** A post as a search page shows it: the whole of its text, by whom, when, and its likes or reactions. */
export interface FeedPostSeen {
  externalId: string
  url: string
  text: string
  author: { handle: string; name: string }
  postedAt: number
  reach: number
}

export type FeedPage =
  | { kind: 'results'; posts: FeedPostSeen[] }
  // The site's sign-in page instead of its search: the extension reads as the operator, signed in.
  | { kind: 'signed-out' }
  // Anything else that is not the search asked for, by its title.
  | { kind: 'unreadable'; title: string }

/**
 * X's search, as x.com draws it: each post an `article` with the test id
 * `tweet`, its words in `tweetText`, its link and time in the `<time>` under
 * its author's name (`/<handle>/status/<id>`), its likes in the like
 * button's label ("2 Likes. Like"). A promoted post has no `<time>`, so it
 * is left out. A quoted post sits inside the one quoting it, after it, so
 * the first of each is the post's own.
 */
export async function readXSearch(waitMs: number): Promise<FeedPage> {
  const signedOut = () => /^\/(?:i\/flow\/login|login)/.test(location.pathname)
  const articles = () => [...document.querySelectorAll('article[data-testid="tweet"]')]
  const settled = () => signedOut() || articles().length > 0 || document.querySelector('[data-testid="emptyState"]') !== null
  for (let waited = 0; waited < waitMs && !settled(); waited += 500) await new Promise((resolve) => setTimeout(resolve, 500))
  if (signedOut()) return { kind: 'signed-out' }
  if (!location.pathname.startsWith('/search')) return { kind: 'unreadable', title: document.title }
  const count = (label: string | null | undefined): number => Number(/^[\d\s.,]+/.exec(label ?? '')?.[0].replace(/\D/g, '') || 0)
  const posts = articles().flatMap((article): FeedPostSeen[] => {
    const time = article.querySelector('[data-testid="User-Name"] time')
    const link = /^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)$/.exec(time?.closest('a')?.getAttribute('href') ?? '')
    const at = Date.parse(time?.getAttribute('datetime') ?? '')
    if (!link?.[1] || !link[2] || Number.isNaN(at)) return []
    const name = article.querySelector('[data-testid="User-Name"] a')?.textContent?.trim() ?? ''
    const words = article.querySelector('[data-testid="tweetText"]')
    const liked = article.querySelector('[data-testid="like"], [data-testid="unlike"]')?.getAttribute('aria-label')
    return [
      {
        externalId: link[2],
        url: `https://x.com/${link[1]}/status/${link[2]}`,
        text: ((words as HTMLElement | null)?.innerText ?? words?.textContent ?? '').trim(),
        author: { handle: link[1], name: name === '' ? link[1] : name },
        postedAt: at,
        reach: count(liked),
      },
    ]
  })
  return { kind: 'results', posts }
}

/**
 * LinkedIn's search of posts, as its new search page draws it: each result
 * a `listitem` whose post text has the id `translatable-commentary-…`, which
 * names the post (`shareId=…`, `ugcPostId=…`); its words in the
 * `expandable-text-box`, whole even where the page cuts them short; its
 * author the first link to a person (`/in/<slug>`) or a company page
 * (`/company/<slug>`) with a name; its reactions the number on the button
 * with the thumbs-up icon. The page writes when in the reader's language
 * ("1 d"), so the time is read from the post's id instead, whose first 41
 * bits are the millisecond it was made.
 */
export async function readLinkedInSearch(waitMs: number): Promise<FeedPage> {
  const signedOut = () => /^\/(?:login|authwall|checkpoint|uas\/login)/.test(location.pathname)
  const commentaries = () => [...document.querySelectorAll('[role="listitem"] [id^="translatable-commentary-"]')]
  for (let waited = 0; waited < waitMs && !signedOut() && commentaries().length === 0; waited += 500) {
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  if (signedOut()) return { kind: 'signed-out' }
  if (!location.pathname.startsWith('/search/results/content')) return { kind: 'unreadable', title: document.title }
  const urnKinds: Record<string, string> = { shareId: 'share', ugcPostId: 'ugcPost', activityId: 'activity' }
  const seen = new Set<Element>()
  const posts = commentaries().flatMap((commentary): FeedPostSeen[] => {
    const item = commentary.closest('[role="listitem"]')
    // A reshare holds the post it shares: the item is the reshare's, read once.
    if (item === null || seen.has(item)) return []
    seen.add(item)
    const named = /(shareId|ugcPostId|activityId)=(\d+)/.exec(commentary.id)
    const kind = named?.[1] === undefined ? undefined : urnKinds[named[1]]
    if (kind === undefined || named?.[2] === undefined) return []
    const id = named[2]
    const author = [...item.querySelectorAll('a[href]')].flatMap((anchor) => {
      const profile = /linkedin\.com\/(in|company)\/([^/?#]+)/.exec(anchor.getAttribute('href') ?? '')
      // The name is the link's first line of text: a person's link goes on with their degree and headline.
      const leaf = [...anchor.querySelectorAll('*')].find((node) => node.children.length === 0 && (node.textContent ?? '').trim() !== '')
      const name = (leaf?.textContent ?? '').trim()
      if (!profile?.[1] || !profile[2] || name === '') return []
      return [{ handle: profile[1] === 'company' ? `company/${profile[2]}` : profile[2], name }]
    })[0]
    if (author === undefined) return []
    const box = item.querySelector('[data-testid="expandable-text-box"]')
    const reactions = [...item.querySelectorAll('button')].find((button) => button.querySelector('svg[id^="thumbs-up"]') !== null)
    const number = [...(reactions?.querySelectorAll('*') ?? [])].find(
      (node) => node.children.length === 0 && /^[\d\s.,]+$/.test((node.textContent ?? '').trim())
    )
    return [
      {
        externalId: `urn:li:${kind}:${id}`,
        url: `https://www.linkedin.com/feed/update/urn:li:${kind}:${id}/`,
        text: ((box as HTMLElement | null)?.innerText ?? box?.textContent ?? '').trim(),
        author,
        postedAt: Number(BigInt(id) >> 22n),
        reach: Number((number?.textContent ?? '0').replace(/\D/g, '') || 0),
      },
    ]
  })
  return { kind: 'results', posts }
}
