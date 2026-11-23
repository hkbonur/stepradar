/**
 * What an old.reddit page shows, read inside Reddit's own tab
 * (background.ts runs it with `chrome.scripting.executeScript`). Chrome
 * sends only this function's source into the tab, so it must use nothing
 * from outside its own body: no imports, no module constants, no helpers
 * declared elsewhere. Types are erased and fine.
 */

/** A post as a subreddit's listing shows it: everything but its text, which only its own page holds. */
export interface ListedPost {
  externalId: string
  url: string
  title: string
  author: string
  postedAt: number
  comments: number
  score: number
  community: string
}

export type RedditPage =
  | { kind: 'listing'; posts: ListedPost[] }
  | { kind: 'thread'; post: ListedPost & { text: string } }
  | { kind: 'rules'; rules: string }
  // A challenge, a login wall, a removed subreddit: anything that is not the page asked for, by its title.
  | { kind: 'unreadable'; title: string }

export function readRedditPage(): RedditPage {
  const text = (element: Element | null | undefined): string =>
    (element?.textContent ?? '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .trim()
  const listed = (thing: Element): ListedPost | null => {
    const data = (thing as HTMLElement).dataset
    if (!data.fullname?.startsWith('t3_') || data.promoted === 'true' || !data.permalink || !data.author) return null
    return {
      externalId: data.fullname,
      url: `https://old.reddit.com${data.permalink}`,
      title: text(thing.querySelector('a.title')),
      author: data.author,
      postedAt: Number(data.timestamp),
      comments: Number(data.commentsCount ?? 0),
      score: Number(data.score ?? 0),
      community: data.subreddit ?? '',
    }
  }
  const path = location.pathname
  if (/^\/r\/[^/]+\/about\/rules/.test(path)) {
    const items = [...document.querySelectorAll('.subreddit-rule-item')]
    if (items.length === 0 && !document.querySelector('#subreddit-rule-list')) return { kind: 'unreadable', title: document.title }
    const rules = items.map((item, index) => {
      const title = text(item.querySelector('.subreddit-rule-title'))
      const description = text(item.querySelector('.subreddit-rule-description'))
      return description === '' ? `${index + 1}. ${title}` : `${index + 1}. ${title}\n${description}`
    })
    return { kind: 'rules', rules: rules.join('\n\n') }
  }
  if (/^\/r\/[^/]+\/comments\//.test(path)) {
    const thing = document.querySelector('#siteTable > .thing.link')
    const post = thing && listed(thing)
    if (!post) return { kind: 'unreadable', title: document.title }
    return { kind: 'thread', post: { ...post, text: text(thing.querySelector('.usertext-body .md')) } }
  }
  const things = document.querySelectorAll('#siteTable > .thing')
  if (!document.querySelector('#siteTable')) return { kind: 'unreadable', title: document.title }
  return { kind: 'listing', posts: [...things].flatMap((thing) => listed(thing) ?? []) }
}
