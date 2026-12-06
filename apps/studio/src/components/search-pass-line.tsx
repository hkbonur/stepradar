import { plural } from '@stepradar/shared'
import { Alert } from './ui'
import { formatDateTime, relativeTime } from '@/lib/format'

/**
 * How the last pass that searches Google and reads its pages stands, in a
 * line: a backlink pass (ADR 0014) or a segment's prospect pass (ADR 0020).
 * A failed one is red until a pass reads again.
 */

/** A pass that read: when, and how many searches, pages, kept and unresolved results. */
type PassRead = { kind: 'read'; at: number; searched: number; read: number; kept: number; unresolved: number }

type SearchPass =
  | { kind: 'none' }
  | { kind: 'waiting'; claimed: boolean }
  | { kind: 'reading'; startedAt: number }
  | { kind: 'stopped' }
  | PassRead
  | { kind: 'failed'; error: string }

export function SearchPassLine(props: {
  pass: SearchPass
  /** The pass by name: `backlink`, `prospect`. */
  name: string
  /** The button that runs another: `Find backlinks`. */
  again: string
  /** When the next pass runs by itself, where the page knows. */
  next?: number
}) {
  const { pass } = props
  const line = (text: string) => <p className="text-xs text-ash">{text}</p>
  switch (pass.kind) {
    case 'none':
      return line(`No ${props.name} pass yet.`)
    case 'waiting':
      return line(
        pass.claimed
          ? 'The extension is searching Google in an incognito window.'
          : 'Waiting for the extension to search Google: Chrome must be open with Stepradar’s extension.'
      )
    case 'reading':
      return line(`Reading the pages Google found, since ${formatDateTime(pass.startedAt)}.`)
    case 'stopped':
      return line(`The last pass stopped before it finished. ${props.again} to run another.`)
    case 'failed':
      return (
        <Alert tone="danger" title={`The last ${props.name} pass failed`}>
          {pass.error}
        </Alert>
      )
    case 'read':
      return line(`${readWords(pass, props.name)}${props.next === undefined ? '' : ` Next pass ${relativeTime(props.next)}.`}`)
  }
}

/** How a pass that read ended: when, its counts, then in a sentence of its own the results Google gave no address for. */
function readWords(pass: PassRead, name: string): string {
  const counts = `Last pass ${relativeTime(pass.at)}: ${pass.searched} ${name} ${plural(pass.searched, 'search', 'searches')}, ${pass.read} ${plural(pass.read, 'page', 'pages')} read, ${pass.kept} kept.`
  if (pass.unresolved === 0) return counts
  const results = `${pass.unresolved} ${plural(pass.unresolved, 'result', 'results')}`
  return `${counts} Google gave no address for ${results}; the next pass tries ${plural(pass.unresolved, 'it', 'them')} again.`
}
