import type { Id, TableNames } from '@stepradar/convex/_generated/dataModel'

/**
 * The ids the session passes to the tools, checked before the backend is
 * asked: a backend's validator refuses a malformed id in words meant for
 * developers, and the session then cannot tell what it got wrong.
 */

/** A refusal this server words for the session itself, without asking the backend. */
export class ToolRefusal extends Error {}

/**
 * The shape every Convex document id has: lowercase letters and digits, a
 * few dozen of them. Loose on purpose: it catches a title, a link or a
 * short name passed for an id, and leaves which list an id belongs to to
 * the backend.
 */
const ID_SHAPE = /^[0-9a-z]{20,}$/

/** `raw` as an id, or a refusal naming what was expected and which tool gives it. */
export function checkedId<Table extends TableNames>(raw: string, what: string, from: string): Id<Table> {
  // The boundary: the session's text becomes an id of the table the tool's backend function takes.
  if (ID_SHAPE.test(raw)) return raw as Id<Table>
  throw new ToolRefusal(`"${raw}" is not ${what} id. Pass the id exactly as ${from} gave it.`)
}
