import { api } from '@stepradar/convex/_generated/api'
import { EXTENSION_SEEN_MS, LISTEN_COMMAND } from '@stepradar/shared'
import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type React from 'react'
import { CopyCommand } from '@/components/copy-button'
import { DraftSteps } from '@/components/draft-guide'
import { Card, PageBody, PageHeader, Skeleton } from '@/components/ui'

export const Route = createFileRoute('/help')({ component: HelpPage })

/**
 * Help (DESIGN.md, Help): one page an operator new to Stepradar
 * reads once and comes back to. What it does and does not do, a day in five
 * steps, how to work a draft, what Activity, the sidebar's status line and the blockers mean,
 * and the words the studio uses (CONTEXT.md), in plain sentences.
 */
function HelpPage() {
  const workspace = useQuery(api.private.workspace.get, {})
  if (workspace === undefined) return <Skeleton className="m-6 h-96 max-w-[46rem] rounded-[10px]" />
  // The root sends every page to the setup until the product exists.
  if (workspace === null) return null
  const sponsor = workspace.sponsorName
  return (
    <>
      <PageHeader title="How Stepradar works" />
      <PageBody>
        <Card title="What it does">
          <div className="max-w-[65ch] space-y-3">
            <p>
              Stepradar finds people on Reddit, X, LinkedIn and product forums who may need {sponsor}: someone asking for a tool, weighing
              one, or stuck with a competitor. For each, Claude drafts a reply in your account’s tone, and a judge reads it before you do.
            </p>
            <p>
              It also finds pages on other sites whose readers may need {sponsor}, under Backlinks, and drafts the message to each site when
              you ask. AI answers shows what Google’s AI Overview tells someone who asks your customers’ questions.
            </p>
            <p>
              Under Prospects it finds organizations whose own sites show they may need {sponsor}, a segment at a time, with who to write to
              as the site publishes it, and drafts one email to each when you ask. You settle the segments with Claude there, and mark what
              you hear back, so the inbox can say which segment answers.
            </p>
            <p>
              It never posts or sends on its own. Every word that goes out is one you approved, from your own account or your own mailbox.
              It never likes, votes, follows or joins, and a draft that names {sponsor} says that you build it.
            </p>
          </div>
        </Card>

        <Card title="A day with Stepradar">
          <ol className="max-w-[65ch] list-decimal space-y-2 pl-5 marker:text-ash">
            <li>
              Every hour it looks in the subreddits and forums each account listens in, and searches Reddit, X and LinkedIn for your
              product’s words, or the searches you set on the account’s page.
            </li>
            <li>
              Claude, in your own Claude Code session, reads each new thread and keeps only those with someone who may need {sponsor}.
            </li>
            <li>
              For each thread it keeps, Claude writes a reply in the account’s tone. A judge reads it and passes on a weak one, with why.
            </li>
            <li>The draft waits in your inbox with Claude’s brief. You change what you like, then post it.</li>
            <li>Stepradar finds what went out, reads the comments under it, and drafts an answer to each.</li>
          </ol>
        </Card>

        <Card title="Working a draft">
          <div className="max-w-[65ch]">
            <DraftSteps sponsor={sponsor} />
          </div>
        </Card>

        <Card
          title="Activity, and the foot of the sidebar"
          description="What Stepradar does behind the scenes, and the one line at the foot of the sidebar that says how it stands."
        >
          <dl className="max-w-[65ch] space-y-3">
            <Term name="The line at the foot">
              One dot and a few words, the most pressing first. “Claude Code isn’t listening” (amber) opens its section in Settings;
              “Waiting for Chrome” (amber) means an account needs the extension and it has not asked for work in the last{' '}
              {EXTENSION_SEEN_MS / 60_000} minutes, and opens its section in Settings, where you pair it. Otherwise it says what the agents
              do: Working (green), Waits on you (amber) or Idle (grey), and opens Activity.
            </Term>
            <Term name="Claude Code">Your Claude Code session does the reading and writing, on your subscription.</Term>
            <Term name="Chrome extension">
              Reads Reddit, X and LinkedIn and posts the Reddit replies you approve, in your own Chrome, signed in to each.
            </Term>
            <Term name="Activity">
              In the sidebar: what runs now, what runs next and when, and what ran today, a line per look for an account with how many
              threads it read and how many it kept with someone who may need {sponsor}. Amber waits on you; red failed, with why.
            </Term>
            <Term name="Listen now">In Activity, under Next: looks now instead of at the next hour.</Term>
          </dl>
        </Card>

        <Card title="When something waits on you" description="A strip under the inbox’s bar until it is cleared, then gone by itself.">
          <dl className="max-w-[65ch] space-y-3">
            <Term name="Claude Code is not listening">
              Nothing is read or written until a session listens. Run this in Claude Code and leave it running:
              <span className="mt-2 block">
                <CopyCommand command={LISTEN_COMMAND} />
              </span>
            </Term>
            <Term name="The Chrome extension is not connected, or has gone quiet">
              Open Chrome, signed in to the account’s site as the account. If it was never paired, make its token in Settings and paste it
              into the extension’s options.
            </Term>
            <Term name="An account listens in no subreddit, or listens nowhere">
              Open the account’s page and add where it listens, or pause it.
            </Term>
            <Term name="Something failed">The reason is in its own words, with Retry.</Term>
          </dl>
        </Card>

        <Card title="The words it uses">
          <dl className="max-w-[65ch] space-y-3">
            <Term name="Account">
              One of your own accounts on one platform, such as u/name on Reddit, @name on X or on a forum, or in/name on LinkedIn.
            </Term>
            <Term name="Draft">A reply Claude wrote and the judge passed, waiting for you to post it or skip it.</Term>
            <Term name="Brief">Claude’s read of a draft: what the thread asks, what the rules allow, its call and a few alternatives.</Term>
            <Term name="Comment">Someone answered what you posted. Stepradar drafts an answer for you.</Term>
            <Term name="Switcher">
              Someone stuck with a competitor. You write to them yourself, by hand; Stepradar drafts a message only when you ask.
            </Term>
            <Term name="Backlink">
              A page on someone else’s site whose readers may need {sponsor}, found on Google each week, the ones comparing your competitors
              first. You write to the site yourself; Stepradar drafts the message when you ask, as you and after your writing guide in
              Settings, one follow-up a week on, and an answer to what the site writes back. It reads the page after to see if it went live,
              and each month to see if it was lost.
            </Term>
            <Term name="Segment">
              One kind of organization {sponsor} is for, with what Stepradar searches Google for each week. Claude proposes them from a
              research, or you talk them through with it under Prospects; nothing is searched for one until you keep it.
            </Term>
            <Term name="Prospect">
              An organization found for a segment, with the words on its page that say why, and who to write to. You send the email
              yourself, one a year to each, and mark whether they wrote back, signed up or said no.
            </Term>
            <Term name="Where your results point">
              Up to three lines on the inbox, counted from what you marked: the segment whose prospects write back, the ones you wrote to
              and heard nothing from, and a segment that stays silent.
            </Term>
            <Term name="Community">
              A subreddit or a forum’s category an account listens in. Stepradar reads its rules, and never names {sponsor} where they
              forbid it.
            </Term>
            <Term name="Rules and facts">
              On an account’s page: what the writer must always or never do, and what is true of you or {sponsor}, read before every reply.
            </Term>
            <Term name="Blocker">Something only you can do before Stepradar can go on.</Term>
          </dl>
        </Card>
      </PageBody>
    </>
  )
}

function Term(props: { name: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="font-medium text-ink">{props.name}</dt>
      <dd className="mt-0.5">{props.children}</dd>
    </div>
  )
}
