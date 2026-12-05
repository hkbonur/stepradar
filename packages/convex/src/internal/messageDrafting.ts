import { refusal } from '../lib/errors'
import { backlinkReaders } from '../providers/backlinks'
import { pageText } from '../providers/site/http'
import { draftChecked } from './drafting'

/**
 * What a message to a backlink's site (ADR 0016) and an email to a prospect
 * (ADR 0020) share: the page it speaks of, read again just before, and a
 * draft the judge reads, sent back to the writer once with the judge's fix.
 * Either refuses with words that name the message and its reader.
 */

/** How a refusal names the message, the page it speaks of, and what the operator can do instead. */
export interface MessageWords {
  /** The message with its article, as in "could not draft a message": `a message`, `an email`. */
  one: string
  /** The message as "the judge did not pass the message" names it. */
  the: string
  /** Who the judge reads it as: the site's editor, the person it goes to. */
  readAs: string
  /** The page it speaks of, at the start of a sentence: `The page`. */
  page: string
  /** What the operator can do once the page is gone. */
  otherwise: string
}

/**
 * A drafted message the judge passed: written and checked by code (internal
 * `draftChecked`), refused when the writer's second draft still breaks a
 * rule, read by the judge, and written once more with its fix when it fails;
 * a second failure is refused with the fix.
 */
export async function draftJudged<Brief extends { problems: string[] }, Draft>(
  write: (brief: Brief) => Promise<Draft>,
  brief: Brief,
  check: { problemsOf: (draft: Draft) => string[]; tellsOf: (draft: Draft) => string[] },
  judge: (draft: Draft) => Promise<{ passes: boolean; fix: string }>,
  words: MessageWords
): Promise<Draft> {
  const once = async (problems: string[]) => {
    const written = await draftChecked(write, { ...brief, problems }, check)
    if (written.problems.length > 0)
      throw refusal(`The writer could not draft ${words.one} that keeps the rules: ${written.problems.join(' ')}`)
    return { draft: written.draft, ...(await judge(written.draft)) }
  }
  const first = await once([])
  const last = first.passes ? first : await once([first.fix])
  if (!last.passes) throw refusal(`The judge did not pass ${words.the}, read as ${words.readAs}: ${last.fix}`)
  return last.draft
}

/** The page's text as a visitor reads it now; refused when it cannot be read, since the message speaks of what it says. */
export async function pageTextNow(url: string, words: MessageWords): Promise<string> {
  const read = await backlinkReaders().readPage(url)
  switch (read.kind) {
    case 'read':
      return pageText(read.html)
    case 'not_now':
      throw refusal(
        `${words.page} could not be read just now (${read.why}), and ${words.the} speaks of what it says: try again in a while.`
      )
    case 'unreadable':
      throw refusal(`${words.page} can no longer be read (${read.why}), and ${words.the} speaks of what it says: ${words.otherwise}.`)
  }
}
