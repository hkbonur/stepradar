import React from 'react'
import { Button } from './ui'

/**
 * How to work a reply draft, in three steps (DESIGN.md, Inbox): shown over
 * the reply drafts the operator opens until they press Got it, and on the
 * help page for good.
 * The words name what the open reply shows: Claude's call, the reply box,
 * the alternatives and the chat, Post to Reddit or I posted it.
 */
export function DraftSteps(props: { sponsor: string }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-graphite marker:font-mono marker:text-ash">
      <li>
        <span className="font-medium text-ink">Read Claude’s call first.</span> Post it, post it without naming {props.sponsor}, ask a
        question first, or skip it, with why. Under it: what the thread asks, what its comments already say and what the community’s rules
        allow.
      </li>
      <li>
        <span className="font-medium text-ink">Make the reply yours.</span> Change any word in the box. Alternatives offers other versions
        to use, and the chat under the draft asks Claude to change it.
      </li>
      <li>
        <span className="font-medium text-ink">Post it from your own account.</span> On Reddit, Post to Reddit posts exactly what you
        approved. On a forum, X or LinkedIn, Copy it, post it there by hand, then press I posted it. Skip… passes on one not worth posting,
        with why.
      </li>
    </ol>
  )
}

/** Where the browser remembers that the operator dismissed the guide; a per-viewer convenience, never shared. */
const SEEN_KEY = 'stepradar.draftGuideSeen'

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null
  } catch {
    // Storage blocked (private mode): the guide shows, and Got it hides it for this page.
    return false
  }
}

/** The three steps over each reply draft the operator opens, until Got it; the help page keeps them for good. */
export function FirstDraftGuide(props: { sponsor: string }) {
  const [shown, setShown] = React.useState(() => !seen())
  if (!shown) return null
  const dismiss = () => {
    try {
      localStorage.setItem(SEEN_KEY, String(Date.now()))
    } catch {
      // Storage blocked: hidden for this page only.
    }
    setShown(false)
  }
  return (
    <section aria-label="How to work a draft" className="rounded-xl border border-mist bg-paper-tint px-4 py-3.5 text-sm sm:px-5">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h2 className="text-title">Your first draft: three steps</h2>
        <Button size="sm" variant="ghost" onClick={dismiss}>
          Got it
        </Button>
      </div>
      <div className="mt-2">
        <DraftSteps sponsor={props.sponsor} />
      </div>
    </section>
  )
}
