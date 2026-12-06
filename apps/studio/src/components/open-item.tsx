import { api } from '@stepradar/convex/_generated/api'
import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import type { FunctionArgs } from 'convex/server'
import React from 'react'
import { OpenBacklink } from './open-backlink'
import { OpenComment } from './open-comment'
import { OpenProspect } from './open-prospect'
import type { ItemActions, SessionState } from './open-item-parts'
import { OpenReply } from './open-reply'
import { OpenSwitcher } from './open-switcher'
import { Skeleton } from './ui'
import type { InboxItem } from '@/lib/use-inbox'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/**
 * The open item, beside the list (DESIGN.md, Inbox): one reply draft, a
 * comment with its drafted answer, a switcher or a backlink, whole, with
 * what the operator does with it. Each kind has a file of its own with its
 * actions (open-reply.tsx, open-comment.tsx, open-switcher.tsx,
 * open-backlink.tsx), sharing the parts
 * above them (open-item-parts.tsx). Each action says what it did through the
 * page (`ItemActions`), and one that takes the item off the list opens the
 * next.
 */

/** The item query moves its clock an hour at a time: only whether a draft asks for its link reads it. */
const ITEM_STEP_MS = 3_600_000

type ItemRef = FunctionArgs<typeof api.private.inbox.item>['item']

/** Which item the open pane reads, by its kind and id. */
function refOf(item: InboxItem): ItemRef {
  switch (item.kind) {
    case 'reply':
      return { kind: 'reply', id: item.id }
    case 'comment':
      return { kind: 'comment', id: item.id }
    case 'switcher':
      return { kind: 'switcher', id: item.id }
    case 'backlink':
      return { kind: 'backlink', id: item.id }
    case 'prospect':
      return { kind: 'prospect', id: item.id }
  }
}

/**
 * The item as the backend reads it whole (core/inbox.ts `inboxItem`). Mounted
 * once per item (the page keys it by id), so nothing typed into one item's
 * draft reaches another's. Its title takes focus when the page opened it
 * after an action, so the keyboard carries on from there.
 */
export function OpenItem(props: { item: InboxItem; focus: boolean; actions: ItemActions; session: SessionState }) {
  const now = useNow(ITEM_STEP_MS)
  const open = useStableQuery(api.private.inbox.item, { item: refOf(props.item), now: Math.floor(now / ITEM_STEP_MS) * ITEM_STEP_MS })
  const titleId = `${props.item.id}-title`
  const loaded = open !== undefined && open !== null
  React.useEffect(() => {
    if (props.focus && loaded) document.getElementById(titleId)?.focus()
  }, [props.focus, loaded, titleId])
  if (open === undefined) return <OpenSkeleton />
  if (open === null) return <p className="text-ash">This no longer waits on you.</p>
  return (
    <article aria-labelledby={titleId} className="flex flex-col gap-5">
      <BackToList />
      {open.kind === 'reply' && <OpenReply open={open} titleId={titleId} actions={props.actions} session={props.session} />}
      {open.kind === 'comment' && <OpenComment open={open} titleId={titleId} actions={props.actions} />}
      {open.kind === 'switcher' && <OpenSwitcher open={open} titleId={titleId} actions={props.actions} />}
      {open.kind === 'backlink' && <OpenBacklink open={open} titleId={titleId} actions={props.actions} />}
      {open.kind === 'prospect' && <OpenProspect open={open} titleId={titleId} actions={props.actions} />}
    </article>
  )
}

/** On a narrow screen the open item takes the page: the way back to the list. */
function BackToList() {
  return (
    <Link
      to="/"
      search={(prev) => ({ ...prev, item: undefined })}
      className="inline-flex items-center gap-1.5 self-start rounded-md text-sm text-graphite outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11 lg:hidden"
    >
      <ArrowLeftIcon aria-hidden size={14} />
      Everything that waits
    </Link>
  )
}

function OpenSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4">
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-6 w-4/5" />
      <Skeleton className="h-48 rounded-xl" />
    </div>
  )
}
