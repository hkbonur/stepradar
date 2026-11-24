import type { DiscussionPost, DraftBrief, ReplyOrigin, ReplyStatus, SponsorProfile, StuckWith } from '@stepradar/shared'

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
  dana: { handle: 'dana_automates', name: 'dana_automates' },
  kai: { handle: 'buildwithkai', name: 'buildwithkai' },
  mira: { handle: 'mira_ships', name: 'mira_ships' },
  joe: { handle: 'opsjoe', name: 'opsjoe' },
  tom: { handle: 'tomtries', name: 'tomtries' },
}

/** One of Ada's seeded replies on Reddit, by where it stands: a draft with what the judge found it adds, one passed on with why, or one posted. */
export type SeededReply = {
  key: string
  origin: ReplyOrigin
  author: { handle: string; name: string }
  /** The subreddit it was said in. */
  subreddit: string
  /** The post's title; null on a comment, which has none. */
  title: string | null
  post: string
  /** Its score when heard. */
  score: number
  /** What the post asks about, for the classifier's reason; absent on what was said to the account. */
  about: string | undefined
  hoursAgo: number
  text: string
} & (
  | { status: Extract<ReplyStatus, 'draft'>; judgeNote: string }
  | { status: Extract<ReplyStatus, 'skipped'>; skipReason: string }
  | { status: Extract<ReplyStatus, 'posted'> }
)

/** Ada's replies on Reddit, by where they stand. */
export const SEEDED_REPLIES: SeededReply[] = [
  {
    key: '1',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.kai,
    subreddit: 'n8n',
    title: 'Most n8n tutorials skip the only hard part',
    post: 'Unpopular opinion: most n8n tutorials skip the only hard part, the error path.',
    score: 214,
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
    subreddit: 'automation',
    title: "What's your go-to setup for AI agent workflows?",
    post: 'Mine keeps breaking on Mondays.',
    score: 87,
    about: 'AI agent workflows',
    hoursAgo: 2,
    status: 'draft',
    text: 'Mondays break because the weekend queue lands at once. Cap the batch size and let the agent work through it in order.',
    judgeNote: 'It explains why Mondays break and gives the fix.',
  },
  {
    key: '3',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.tom,
    subreddit: 'n8n',
    title: 'Webhook stops firing overnight',
    post: 'What do you check first when a webhook stops firing overnight?',
    score: 12,
    about: 'n8n webhooks',
    hoursAgo: 3,
    status: 'draft',
    text: 'The execution log, before anything else. Nine times out of ten the webhook fired and a later step failed quietly.',
    judgeNote: 'It answers what to check first, with where to look.',
  },
  {
    key: '4',
    origin: 'comment',
    author: SEEDED_REPLY_AUTHORS.mira,
    subreddit: 'n8n',
    title: null,
    post: 'Tried your retry setup, and it ran twice. Any idea why?',
    score: 4,
    about: undefined,
    hoursAgo: 4,
    status: 'posted',
    text: 'The trigger retried too. Turn retries off on the trigger and keep them on the one step that calls out.',
  },
  {
    key: '5',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.kai,
    subreddit: 'n8n',
    title: 'Is n8n still worth learning?',
    post: 'Or is it all agents now?',
    score: 340,
    about: 'n8n tutorials',
    hoursAgo: 50,
    status: 'posted',
    text: 'Both. The agent decides, the workflow does the boring part reliably. Learn the workflow first.',
  },
  {
    key: '6',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.joe,
    subreddit: 'automation',
    title: 'I finally get why people name every step',
    post: 'Three weeks into automation and I finally get why people name every step.',
    score: 56,
    about: 'Automation fails',
    hoursAgo: 98,
    status: 'posted',
    text: 'Wait until you rename one six months in and find out which other flow read it by name.',
  },
  {
    key: '7',
    origin: 'search',
    author: SEEDED_REPLY_AUTHORS.mira,
    subreddit: 'automation',
    title: 'Has anyone tried Formstep for client intake?',
    post: 'Looking for something my flow can send.',
    score: 23,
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
    subreddit: 'automation',
    title: 'The new AI bill and small shops',
    post: 'Politics aside, the new AI bill could change automation for small shops overnight.',
    score: 130,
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

/**
 * Someone who asked on Jotform's own help forum, a competitor community the
 * demo reads (ADR 0011): an invented person, stuck on a limit Formstep lifts.
 */
export const SEEDED_COMMUNITY_SWITCHER = {
  externalId: '43500017',
  url: 'https://www.jotform.com/answers/43500017-send-form-answers-back-to-the-workflow-that-sent-the-form',
  title: 'Send form answers back to the workflow that sent the form',
  text: 'We send a Jotform form to each new client from our onboarding automation. When the client submits, the answers go to a webhook, but the automation that sent the form has already finished, so we keep a spreadsheet of who got which link and match them by hand every morning. Is there a way to have the submission continue the same run?',
  author: { handle: 'Priya_Onboards', name: 'Priya_Onboards' },
  stuckWith: { competitor: 'Jotform', problem: 'its answers cannot continue the automation run that sent the form' },
  quote: 'we keep a spreadsheet of who got which link and match them by hand every morning',
}

/**
 * Mira's question about Formstep (seeded reply 7), as Claude briefed it and
 * talked it through with the operator (ADR 0012): the comments read under
 * it, the brief, and a short draft chat.
 */
export const SEEDED_BRIEF: {
  key: string
  discussion: DiscussionPost[]
  brief: Omit<DraftBrief, 'draft' | 'at'>
  chat: { message: string; answer: { message: string; questions: string[]; draft?: string } }[]
} = {
  key: '7',
  discussion: [
    {
      author: 'opsjoe',
      text: 'We use Typeform for intake, but it cannot pause the flow, so we poll for new answers every five minutes.',
      accepted: false,
    },
    { author: 'nocode_nina', text: 'Same question here. Following.', accepted: false },
  ],
  brief: {
    summary:
      'mira_ships runs client intake through a flow and wants a form the flow itself can send and then wait on. She names Formstep and asks whether anyone has tried it.',
    discussion:
      'Two comments. opsjoe uses Typeform and polls for new answers every five minutes, since it cannot pause the flow; nocode_nina asks the same. Nobody has answered about Formstep, so the question is open.',
    rules:
      'No rules were read for r/automation yet. The thread names Formstep, so a reply may name it, with your affiliation line as written.',
    verdict: 'post',
    why: 'She asks about Formstep by name and nobody in the thread has used it. A short answer that says you build it and what the flow does with the answers meets her question directly. The comments name a real pain, polling, which your reply can speak to without a word against Typeform.',
    variants: [
      {
        label: 'Short answer',
        text: "I'm building Formstep, so take this with salt. Yes: the flow sends one form to the client and waits on the answers before it goes on, so there is nothing to poll.",
        problems: [],
      },
      {
        label: 'With a question back',
        text: "I'm building Formstep, so take this with salt. It does that: the flow sends the form and picks up again when the client answers.\n\nWhat does your flow do once the answers come back? That decides whether it fits.",
        problems: [],
      },
    ],
    recommended: { kind: 'variant', index: 1 },
    recommendedWhy: 'Her post leaves out what happens after intake, and asking shows you read it.',
    guidance: [
      'Keep the affiliation line first: the thread is about your own product.',
      'Say only what Formstep does today, and leave out plans.',
      'Read the comments again before you post, in case someone answered meanwhile.',
    ],
  },
  chat: [
    {
      message: 'Should we mention Formstep here? Is it within the rules?',
      answer: {
        message:
          "Yes. She asks about Formstep by name, so naming it answers her, and your draft says the affiliation line first, as it must. r/automation's rules were not read yet, so check its sidebar for a self-promotion rule before you post.",
        questions: [],
      },
    },
    {
      message: 'Make it shorter and end with a question.',
      answer: {
        message: 'Here it is in two sentences, ending on the one detail that decides the fit.',
        questions: ['Does her flow run on n8n, or on something else?'],
        draft:
          "I'm building Formstep, so take this with salt. The flow sends the client one form and waits on the answers, so nothing polls: what happens in your flow once they come back?",
      },
    },
  ],
}
