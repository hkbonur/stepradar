const ENTITIES: Record<string, string> = {
  '&quot;': '"',
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
  '&hellip;': '…',
  '&amp;': '&',
}

/**
 * HTML as the plain text a reader sees, for a Discourse post and a website's
 * page alike: a paragraph, a line break, a list item and a heading end a
 * line; a link keeps its text.
 */
export function htmlText(html: string): string {
  return html
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/(?:p|li|h\d|pre|blockquote|aside|div)>/g, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);|&#x([0-9a-f]+);/gi, (entity, decimal: string | undefined, hex: string | undefined) =>
      codePoint(decimal === undefined ? Number.parseInt(hex ?? '', 16) : Number(decimal), entity)
    )
    .replace(/&(?:quot|lt|gt|nbsp|hellip|amp);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The character at a code point a page wrote as a number; the entity as written when the number names none. */
function codePoint(point: number, entity: string): string {
  return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity
}

/** A text of at most `max` characters, cut at a word and marked as cut. */
export function cutShort(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = cut.lastIndexOf(' ')
  return `${cut.slice(0, end > 0 ? end : max).trimEnd()}…`
}

/** Pages for an ask, each in a `<page>` tag with its place in the ask as its id and its address, its text cut to `max`. */
export function pagesBlock(pages: readonly { url: string; text: string }[], max: number): string {
  return pages.map((page, index) => `<page id="${index}" url="${page.url}">\n${cutShort(page.text, max)}\n</page>`).join('\n\n')
}
