import type { ReplyOrigin, ReplyStatus, SponsorProfile, StuckWith } from '@stepradar/shared'

/**
 * The demo's hand-written content (internal/seed.ts): Ada's replies by where
 * they stand, and someone on the forum stuck with a competitor. Words only;
 * the seed stores them.
 */

/** The demo sponsor's profile: what people call what Formstep does and what they compare it with. */
export const SPONSOR_PROFILE: SponsorProfile = {
  competitors: ['Typeform', 'Jotform', 'Tally'],
  searchTerms: ['client intake form', 'approval form', 'human in the loop'],
}

const SEEDED_REPLY_AUTHORS = {
  dana: { handle: 'dana_automates', name: 'Dana Ruiz', followers: 12_400 },
  kai: { handle: 'buildwithkai', name: 'Kai Lund', followers: 25_800 },
  mira: { handle: 'mira_ships', name: 'Mira Chen', followers: 5_400 },
  joe: { handle: 'opsjoe', name: 'Joe Park', followers: 3_100 },
  tom: { handle: 'tomtries', name: 'Tom Ek', followers: 410 },
}

/** One of Ada's seeded replies on X, by where it stands: a draft with what the judge found it adds, one passed on with why, or one posted. */
export type SeededReply = {
  key: string
  origin: ReplyOrigin
  author: { handle: string; name: string; followers: number }
  post: string
  /** What the post asks about, for the classifier's reason; absent on what was said to the account. */
  about: string | undefined
  hoursAgo: number
  text: string
} & (
  | { status: Extract<ReplyStatus, 'draft'>; judgeNote: string }
  | { status: Extract<ReplyStatus, 'skipped'>; skipReason: string }
  | { status: Extract<ReplyStatus, 'posted'> }
)

/** Ada's replies on X, by where they stand. */
export const SEEDED_REPLIES: SeededReply[] = [
  {
    key: '1',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.kai,
    post: 'Unpopular opinion: most n8n tutorials skip the only hard part, the error path.',
    about: 'n8n tutorials',
    hoursAgo: 1,
    status: 'draft',
    text: 'Agreed. Set an error workflow before the first real run, and make it post to the channel someone actually reads.',
    judgeNote: 'It names the one setting the thread says tutorials skip.',
  },
  {
    key: '2',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.dana,
    post: "What's your go-to setup for AI agent workflows? Mine keeps breaking on Mondays.",
    about: 'AI agent workflows',
    hoursAgo: 2,
    status: 'draft',
    text: 'Mondays break because the weekend queue lands at once. Cap the batch size and let the agent work through it in order.',
    judgeNote: 'It explains why Mondays break and gives the fix.',
  },
  {
    key: '3',
    origin: 'mention',
    author: SEEDED_REPLY_AUTHORS.tom,
    post: '@ada_automates what do you check first when a webhook stops firing overnight?',
    about: undefined,
    hoursAgo: 3,
    status: 'draft',
    text: 'The execution log, before anything else. Nine times out of ten the webhook fired and a later step failed quietly.',
    judgeNote: 'It answers what to check first, with where to look.',
  },
  {
    key: '4',
    origin: 'comment',
    author: SEEDED_REPLY_AUTHORS.mira,
    post: 'Tried your retry setup, and it ran twice. Any idea why?',
    about: undefined,
    hoursAgo: 4,
    status: 'posted',
    text: 'The trigger retried too. Turn retries off on the trigger and keep them on the one step that calls out.',
  },
  {
    key: '5',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.kai,
    post: 'Is n8n still worth learning, or is it all agents now?',
    about: 'n8n tutorials',
    hoursAgo: 50,
    status: 'posted',
    text: 'Both. The agent decides, the workflow does the boring part reliably. Learn the workflow first.',
  },
  {
    key: '6',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.joe,
    post: 'Three weeks into automation and I finally get why people name every step.',
    about: 'Automation fails',
    hoursAgo: 98,
    status: 'posted',
    text: 'Wait until you rename one six months in and find out which other flow read it by name.',
  },
  {
    key: '7',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.mira,
    post: 'Has anyone tried Formstep for client intake? Looking for something my flow can send.',
    about: 'AI agent workflows',
    hoursAgo: 6,
    status: 'draft',
    text: "I'm building Formstep, so take this with salt. That is what it does: the flow sends one form to the client and waits for the answers before it goes on.",
    judgeNote: 'It answers the question about Formstep and says who is answering.',
  },
  {
    key: '8',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.kai,
    post: 'Politics aside, the new AI bill could change automation for small shops overnight.',
    about: 'Automation fails',
    hoursAgo: 9,
    status: 'skipped',
    text: '',
    skipReason: 'My rule "Never reply to politics." covers this post.',
  },
]

/** Someone on the n8n Community stuck with one of Formstep's competitors, as the classifier read their topic. */
export const SEEDED_SWITCHER: {
  externalId: string
  url: string
  title: string
  text: string
  author: { handle: string; name: string }
  community: string
  stuckWith: StuckWith
} = {
  externalId: '58213',
  url: 'https://community.n8n.io/t/typeform-webhook-drops-hidden-fields/58213',
  title: 'Typeform webhook drops hidden fields',
  text: 'Our intake runs Typeform into n8n, and the webhook keeps dropping the hidden fields we pass in the link, so the flow cannot tell which client answered. Is there a way to get them through, or another form tool that keeps them?',
  author: { handle: 'lena_ops', name: 'Lena Berg' },
  community: 'Questions',
  stuckWith: { competitor: 'Typeform', problem: 'its webhook drops the hidden fields that say which client answered' },
}
