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

/**
 * A comment as a thread's page shows it, with the one it answers: the
 * comment it is nested under, else the post. Its words are its own, never
 * those of the replies under it.
 */
interface PageComment {
  externalId: string
  parentId: string
  author: string
  text: string
  url: string
  postedAt: number
}

/**
 * Whether a thread shows the signed-in operator its comment box: open, closed
 * (archived or locked, so it takes no replies), or unknown while nobody is
 * signed in, since Reddit then shows no box on any thread.
 */
type CommentBox = 'open' | 'closed' | 'signed-out'

export type RedditPage =
  | { kind: 'listing'; posts: ListedPost[] }
  | { kind: 'thread'; post: ListedPost & { text: string }; comments: PageComment[]; commentBox: CommentBox }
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
    // A deleted comment names no author; "load more comments" is a thing but no comment.
    const comments = [...document.querySelectorAll<HTMLElement>('.commentarea .thing.comment')].flatMap((comment): PageComment[] => {
      const data = comment.dataset
      if (!data.fullname?.startsWith('t1_') || !data.author || !data.permalink) return []
      const entry = comment.querySelector(':scope > .entry')
      // The first time in the tagline is when it was posted; an edited one shows when it was edited after it.
      const postedAt = Date.parse(entry?.querySelector('.tagline time')?.getAttribute('datetime') ?? '')
      if (Number.isNaN(postedAt)) return []
      return [
        {
          externalId: data.fullname,
          parentId: comment.parentElement?.closest<HTMLElement>('.thing.comment')?.dataset.fullname ?? post.externalId,
          author: data.author,
          text: text(entry?.querySelector('.usertext-body .md')),
          url: `https://old.reddit.com${data.permalink}`,
          postedAt,
        },
      ]
    })
    // As `postComment` finds the box it posts in.
    const signedIn = text(document.querySelector('#header .user a[href*="/user/"]')) !== ''
    const box = document.querySelector('.commentarea > form.usertext textarea[name="text"]') !== null
    const commentBox = !signedIn ? 'signed-out' : box ? 'open' : 'closed'
    return { kind: 'thread', post: { ...post, text: text(thing.querySelector('.usertext-body .md')) }, comments, commentBox }
  }
  if (path === '/search' || path === '/search/') {
    // Old.reddit's search lists its posts as search results, with a group of subreddits above them that is no post.
    const results = [...document.querySelectorAll<HTMLElement>('.search-result-link[data-fullname^="t3_"]')].flatMap((result) => {
      const link = result.querySelector<HTMLAnchorElement>('a.search-title')
      const author = text(result.querySelector('a.author'))
      const postedAt = Date.parse(result.querySelector('.search-time time')?.getAttribute('datetime') ?? '')
      const href = link?.getAttribute('href')
      // A deleted post names no author, and one with no link or time is nothing to read.
      if (!result.dataset.fullname || !href || author === '' || Number.isNaN(postedAt)) return []
      const count = (element: Element | null) => Number(/-?\d+/.exec(text(element))?.[0] ?? 0)
      const post: ListedPost = {
        externalId: result.dataset.fullname,
        url: `https://old.reddit.com${new URL(href, location.origin).pathname}`,
        title: text(link),
        author,
        postedAt,
        comments: count(result.querySelector('.search-comments')),
        score: count(result.querySelector('.search-score')),
        community: text(result.querySelector('.search-subreddit-link')).replace(/^\/?r\//, ''),
      }
      return [post]
    })
    // A search that found nothing still shows its page; anything else (a challenge, a login wall) shows none of it.
    if (results.length > 0 || document.querySelector('.search-page, #noresults')) return { kind: 'listing', posts: results }
  }
  const things = document.querySelectorAll('#siteTable > .thing')
  if (!document.querySelector('#siteTable')) return { kind: 'unreadable', title: document.title }
  return { kind: 'listing', posts: [...things].flatMap((thing) => listed(thing) ?? []) }
}

/** The operator's comment, as the thread shows it once it is posted. */
export interface OwnComment {
  permalink: string
  externalId: string
  text: string
}

export type PostStart =
  | { kind: 'signed-out' }
  | { kind: 'closed' }
  | { kind: 'already'; comment: OwnComment }
  | { kind: 'submitted'; user: string; before: string[] }

/**
 * Posts the text as a comment on the thread shown, as the operator signed in
 * to Reddit; runs inside Reddit's tab, so it is self-contained like
 * `readRedditPage`. A comment of theirs that says the same words, as Reddit
 * renders the text's markdown, is returned instead, so a post whose outcome
 * was not known is never doubled. Says which of their comments were there
 * before, so `findComment` knows the new one by its id.
 */
export function postComment(text: string): PostStart {
  const spaced = (value: string | null | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim()
  // As shared `plainWords`, here since nothing outside this function reaches Reddit's tab.
  const plain = (markdown: string): string =>
    spaced(
      markdown
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}(?:[-*+]|\d+[.)]|#{1,6}|>)\s+/gm, '')
        .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
        .replace(/(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?=[^\w*]|$)/g, '$1$2')
        .replace(/`/g, '')
    )
  const rendered = (thing: Element): string => {
    const body = thing.querySelector('.usertext-body .md')
    const blocks = [...(body?.querySelectorAll('p, li, pre, blockquote, h1, h2, h3, h4, h5, h6') ?? [])]
    return spaced(blocks.length === 0 ? body?.textContent : blocks.map((block) => block.textContent).join(' '))
  }
  const user = spaced(document.querySelector('#header .user a[href*="/user/"]')?.textContent)
  if (user === '') return { kind: 'signed-out' }
  const own = [...document.querySelectorAll<HTMLElement>('.commentarea .thing.comment')].filter(
    (thing) => thing.dataset.author === user && thing.dataset.fullname && thing.dataset.permalink
  )
  const same = own.find((thing) => rendered(thing) === plain(text))
  if (same) {
    return {
      kind: 'already',
      comment: {
        permalink: `https://old.reddit.com${same.dataset.permalink}`,
        externalId: same.dataset.fullname ?? '',
        text: rendered(same),
      },
    }
  }
  const form = document.querySelector<HTMLFormElement>('.commentarea > form.usertext')
  const box = form?.querySelector<HTMLTextAreaElement>('textarea[name="text"]')
  if (!form || !box) return { kind: 'closed' }
  box.value = text
  box.dispatchEvent(new Event('input', { bubbles: true }))
  form.requestSubmit()
  return { kind: 'submitted', user, before: own.map((thing) => thing.dataset.fullname ?? '') }
}

export type CommentSeen = { kind: 'found'; comment: OwnComment } | { kind: 'error'; message: string } | { kind: 'waiting' }

/**
 * After `postComment`: the operator's comment that was not there before, once
 * Reddit shows it, with its words as rendered; the error Reddit shows under
 * the box; or neither yet. Self-contained too.
 */
export function findComment(user: string, before: string[]): CommentSeen {
  const spaced = (value: string | null | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim()
  for (const thing of document.querySelectorAll<HTMLElement>('.commentarea .thing.comment')) {
    const id = thing.dataset.fullname
    if (thing.dataset.author !== user || !id || before.includes(id) || !thing.dataset.permalink) continue
    const body = thing.querySelector('.usertext-body .md')
    const blocks = [...(body?.querySelectorAll('p, li, pre, blockquote, h1, h2, h3, h4, h5, h6') ?? [])]
    const text = spaced(blocks.length === 0 ? body?.textContent : blocks.map((block) => block.textContent).join(' '))
    return { kind: 'found', comment: { permalink: `https://old.reddit.com${thing.dataset.permalink}`, externalId: id, text } }
  }
  const shown = [...document.querySelectorAll<HTMLElement>('.commentarea > form.usertext .error')].find(
    (error) => error.style.display !== 'none' && spaced(error.textContent) !== ''
  )
  return shown ? { kind: 'error', message: spaced(shown.textContent) } : { kind: 'waiting' }
}
