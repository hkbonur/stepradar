/**
 * The writer's one retry, for replies and messages to switchers alike: a
 * draft is written once, and once more with the problems named when the
 * first breaks a rule or shows a writing tell (shared `writingTells`). The
 * second draft's problems come back for the caller to act on: a reply is
 * passed on with them, a message is refused with them. Tells left in the
 * second draft are not among them: wording is the operator's to fix, never a
 * reason to lose the draft.
 */
export async function draftChecked<Brief extends { problems: string[] }, Draft>(
  write: (brief: Brief) => Promise<Draft>,
  brief: Brief,
  check: { problemsOf: (draft: Draft) => string[]; tellsOf: (draft: Draft) => string[] }
): Promise<{ draft: Draft; problems: string[] }> {
  const first = await write(brief)
  const firstProblems = [...check.problemsOf(first), ...check.tellsOf(first)]
  if (firstProblems.length === 0) return { draft: first, problems: [] }
  const second = await write({ ...brief, problems: firstProblems })
  return { draft: second, problems: check.problemsOf(second) }
}
