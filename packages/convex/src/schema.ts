import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  accountItemSourceValidator,
  postedValidator,
  accountSourceCountsValidator,
  agentRoleValidator,
  checklistActionValidator,
  heardFitValidator,
  stuckWithValidator,
  switcherStatusValidator,
  selfPromotionValidator,
  connectionStatusValidator,
  providerKeyValidator,
  checklistStatusValidator,
  commentStatusValidator,
  notificationKindValidator,
  notificationStatusValidator,
  quietHoursValidator,
  jobKindValidator,
  jobStatusValidator,
  memoryKindValidator,
  memoryStatusValidator,
  forumValidator,
  platformValidator,
  replyOriginValidator,
  replyStatusValidator,
  replyThreadValidator,
  sponsorProfileValidator,
  voiceCountsValidator,
  voiceValidator,
  skipWhyValidator,
  foundOriginValidator,
  requestAskValidator,
  requestStatusValidator,
  languageModelValidator,
} from './lib/validators'

export default defineSchema({
  // One workspace today (the operator's). Accounts belong to it so a later
  // multi-tenant Stepradar needs no migration.
  workspaces: defineTable({
    name: v.string(),
    sponsorName: v.string(),
    sponsorUrl: v.string(),
    // What the product does, in one sentence the writer says in its own words when an account mentions it.
    sponsorPitch: v.string(),
    // What people call what the product does and what they compare it with (CONTEXT.md, "Product profile").
    sponsorProfile: sponsorProfileValidator,
    // Public origin of the studio app: where a platform's consent page sends the operator back to (internal/connections.ts).
    appUrl: v.string(),
    // The operator's quiet hours, when nothing is pushed (shared notifications.ts); absent when they set none.
    quietHours: v.optional(quietHoursValidator),
    // What answers the agents in real mode (shared LANGUAGE_MODELS): absent is the Anthropic key, as before ADR 0009.
    languageModel: v.optional(languageModelValidator),
  }),

  // What the agents ask of a language model and the operator's Claude session answers (ADR 0009, decision 2): the
  // prompt, the JSON schema the answer must fit, and where it stands. The action that asked waits on its row.
  modelRequests: defineTable({
    purpose: v.string(),
    system: v.string(),
    prompt: v.string(),
    schema: v.string(),
    status: v.union(
      v.object({ kind: v.literal('queued') }),
      v.object({ kind: v.literal('claimed'), at: v.number() }),
      v.object({ kind: v.literal('answered'), at: v.number(), output: v.string() }),
      v.object({ kind: v.literal('failed'), at: v.number(), error: v.string() })
    ),
    createdAt: v.number(),
  }).index('by_status', ['status.kind', 'createdAt']),

  accounts: defineTable({
    workspaceId: v.id('workspaces'),
    name: v.string(),
    handle: v.string(),
    niche: v.string(),
    // Who the account talks to, asked for at setup (docs/plan.md, slice 13) and read by the writer.
    // Absent on an account created before the setup asked for it.
    audience: v.optional(v.string()),
    tone: v.string(),
    bio: v.string(),
    // The account's bible (CONTEXT.md): who it is and how it speaks. Read by the writer.
    bible: v.string(),
    // How the account says it builds the sponsor (CONTEXT.md, "Affiliation line"); a draft naming the sponsor says it as written.
    affiliationLine: v.string(),
    // The one platform the account takes part on (CONTEXT.md, "Account").
    platform: platformValidator,
    // The forum a forum account takes part on, present on a forum account only: read through shared `placeOf`.
    forum: v.optional(forumValidator),
    // 0..1 share of the week's replies that may name the sponsor unasked (CONTEXT.md, "Sponsor dial").
    sponsorDial: v.number(),
    // The daily reply budget (CONTEXT.md, "Reply budget"), REPLIES_PER_DAY_MIN to REPLIES_PER_DAY_MAX; zero turns listening off.
    repliesPerDay: v.number(),
    paused: v.boolean(),
    timezone: v.string(),
    // How the X account this account took over writes, learned from its imported posts (accountItems) and
    // edited by the operator. Absent until the analyst learns it, and again once the history is cleared.
    voice: v.optional(voiceValidator),
    // The subreddits a Reddit account listens in, as the operator listed them (ADR 0009, decision 4): the extension
    // reads each on every sweep. Absent until the operator lists one.
    listensIn: v.optional(v.array(v.string())),
    createdAt: v.number(),
  })
    .index('by_workspace', ['workspaceId'])
    .index('by_platform', ['platform']),

  // The history of the X account an account took over (docs/plan.md, slice 5): imported from the X archive,
  // pasted by the operator, or read from the timeline. Read only: importing never posts, likes or follows.
  // A self-thread is one row with its parts, root first.
  accountItems: defineTable({
    accountId: v.id('accounts'),
    // The X id of the post (a thread's root), or `paste-<hash>` for a pasted post; unique per account.
    externalId: v.string(),
    parts: v.array(v.string()),
    postedAt: v.number(),
    likes: v.number(),
    reposts: v.number(),
    replies: v.number(),
    // Likes plus reposts (core/history.ts, engagementOf), stored so the top posts are read through an index.
    // Set once on import: a stored post is never overwritten, so its counts never change.
    engagement: v.number(),
    // What it answers, as its platform writes the id; absent on an original. A reader's items also keep their link
    // and community, which an archived or pasted post does not know.
    parentId: v.optional(v.string()),
    url: v.optional(v.string()),
    community: v.optional(v.string()),
    // Whether it answers someone else's post (parentId is set), stored for the indexes; the voice is learned from
    // the rest (the originals).
    isReply: v.boolean(),
    // The language X detected; absent when it could not tell.
    lang: v.optional(v.string()),
    source: accountItemSourceValidator,
    importedAt: v.number(),
  })
    .index('by_account_posted', ['accountId', 'postedAt'])
    .index('by_account_external', ['accountId', 'externalId'])
    // The originals (isReply false) most engaging first, and newest first: the top posts and what the analyst reads.
    .index('by_account_reply_engagement', ['accountId', 'isReply', 'engagement', 'postedAt'])
    .index('by_account_reply_posted', ['accountId', 'isReply', 'postedAt']),

  // What an account's imported history counts, kept as posts are imported and deleted (core/history.ts), so
  // the totals and the voice are read from one row and never from every post. One row per account that
  // holds imported posts: none before the first import, and none once Clear history is done.
  accountCounts: defineTable({
    accountId: v.id('accounts'),
    // Every imported post by where it came from; together, all of them.
    bySource: accountSourceCountsValidator,
    // The account's own items counted for the voice (shared VoiceCounts); together, the originals.
    originals: voiceCountsValidator,
    // Clear history is deleting the posts a page at a time; importing and learning the voice wait until it is done.
    clearing: v.boolean(),
  }).index('by_account', ['accountId']),

  // The account's rules and facts (shared memory.ts), the one list the writer reads, written by the operator on the
  // account's page. The operator can retire one; the row stays, so the page can show what the account once kept to.
  memories: defineTable({
    accountId: v.id('accounts'),
    kind: memoryKindValidator,
    text: v.string(),
    status: memoryStatusValidator,
    // When the operator retired it.
    retiredAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index('by_account_status', ['accountId', 'status'])
    .index('by_account_kind_status', ['accountId', 'kind', 'status']),

  // Replies (shared replies.ts): one row per thread the listener heard or the operator pasted, answered or passed
  // on. A written reply waits as a draft until the operator posts it by hand and says so, or presses Submit on Reddit. Never deleted.
  replies: defineTable({
    accountId: v.id('accounts'),
    origin: replyOriginValidator,
    // The platform's id of the post or comment it answers; one row per thread per account, so nothing is answered twice.
    inReplyTo: v.string(),
    thread: replyThreadValidator,
    // The name or phrase of the sponsor's profile the search found the thread by (a competitor, a search term); absent when none did.
    names: v.optional(v.string()),
    // The classifier's read of the post when the listener heard it; Today ranks drafts by it (docs/plan.md, slice 7).
    fit: heardFitValidator,
    status: replyStatusValidator,
    // The reply as written, then as the operator edited it; empty until the writer writes it, and on a post passed on.
    text: v.string(),
    // What the judge found the draft adds to its thread, in one sentence for the operator; absent on a draft written before replies were judged.
    judgeNote: v.optional(v.string()),
    // Why it was passed on: the writer's reason, the rule it broke, the judge's read, the sponsor filter, a stale draft or the operator.
    skipReason: v.optional(v.string()),
    // Why the operator passed on it, when they did and said (shared SKIP_WHYS); the classifier learns from it (ADR 0008).
    skipWhy: v.optional(skipWhyValidator),
    // The operator asked for this reply (Write a reply on a skipped post), so it may name the sponsor.
    operatorAsked: v.boolean(),
    heardAt: v.number(),
    // When the writer wrote it: the reply budget counts these per local day.
    writtenAt: v.optional(v.number()),
    // How it went out, once it did (shared Posted): the operator said so, gave its link, or the match found it, and
    // then its text is the platform's.
    posted: v.optional(postedValidator),
    // When the operator last copied the draft or opened its thread; the match orders its candidates by it (docs/plan.md, slice 5).
    openedAt: v.optional(v.number()),
    mock: v.boolean(),
  })
    .index('by_account_status', ['accountId', 'status'])
    .index('by_account_target', ['accountId', 'inReplyTo'])
    .index('by_account_written', ['accountId', 'writtenAt'])
    .index('by_account_posted', ['accountId', 'posted.at'])
    .index('by_status_heard', ['status', 'heardAt']),

  // A found thread the classifier read and kept no reply for (CONTEXT.md, "Dropped thread"): remembered so the listener
  // reads it once, listed on the replies page with why, where the operator can draft a reply anyway (core/dropped.ts).
  droppedThreads: defineTable({
    accountId: v.id('accounts'),
    // The platform's id of the post read: a forum reply as its topic and number, read once per account.
    externalId: v.string(),
    origin: foundOriginValidator,
    thread: replyThreadValidator,
    // The name or phrase of the sponsor's profile the search found it by; absent when none did.
    names: v.optional(v.string()),
    fit: heardFitValidator,
    // Why it was dropped, as the classifier's verdict says it (shared `fitVerdict`).
    reason: v.string(),
    // Read from the web search's title and snippet only, where no reader reads the thread whole (Reddit without its API).
    snippet: v.boolean(),
    droppedAt: v.number(),
    // Until when the listener leaves it unread (shared `droppedKeepMs`); the next store of the account deletes it after.
    keepUntil: v.number(),
    mock: v.boolean(),
  })
    .index('by_account_external', ['accountId', 'externalId'])
    .index('by_account_dropped', ['accountId', 'droppedAt'])
    .index('by_account_keep', ['accountId', 'keepUntil']),

  // Someone's answer under one of the account's posts or replies, or a mention of the account (shared comments.ts).
  // A fresh one gets an answer: a reply whose inReplyTo is this comment's externalId.
  comments: defineTable({
    accountId: v.id('accounts'),
    // The platform's id of the comment; one row per comment per account.
    externalId: v.string(),
    // The account's item it answers, by the platform's id; absent on a mention.
    inReplyTo: v.optional(v.string()),
    author: v.object({ handle: v.string(), name: v.string() }),
    text: v.string(),
    url: v.string(),
    // Where it was said, so its answer is written under that community's rules; absent where the platform has none.
    community: v.optional(v.string()),
    postedAt: v.number(),
    status: commentStatusValidator,
    heardAt: v.number(),
    mock: v.boolean(),
  })
    .index('by_account_external', ['accountId', 'externalId'])
    .index('by_account_status', ['accountId', 'status'])
    .index('by_account_posted', ['accountId', 'postedAt'])
    // The comments under one of the account's items: the Posted page's threads.
    .index('by_account_parent', ['accountId', 'inReplyTo']),

  // What the notifier pushed, or holds until the operator's quiet hours end (core/notifications.ts). Today's in-app
  // list reads it; in mock mode it is all there is.
  notifications: defineTable({
    kind: notificationKindValidator,
    // The account a comment notification is about; absent on the morning digest, which is about all of them.
    accountId: v.optional(v.id('accounts')),
    commentIds: v.array(v.id('comments')),
    title: v.string(),
    body: v.string(),
    url: v.string(),
    tag: v.string(),
    // When it may be pushed: when it was made, or the end of the quiet hours it was made in.
    dueAt: v.number(),
    status: notificationStatusValidator,
    // When a push run claimed it (status sending); a claim left standing by a run that died is taken back.
    claimedAt: v.optional(v.number()),
    // How many devices it reached once pushed, and what failed.
    devices: v.number(),
    sentAt: v.optional(v.number()),
    error: v.optional(v.string()),
    mock: v.boolean(),
  })
    .index('by_status_due', ['status', 'dueAt'])
    .index('by_tag', ['tag'])
    // Deleting an account deletes its notifications (core/accounts.ts `deleteAccountPage`).
    .index('by_account', ['accountId']),

  // One row per device the operator turned notifications on in (the browser's push subscription).
  pushSubscriptions: defineTable({
    endpoint: v.string(),
    p256dh: v.string(),
    auth: v.string(),
    // The device as the studio named it, e.g. "Chrome on macOS".
    label: v.string(),
    createdAt: v.number(),
    lastOkAt: v.optional(v.number()),
  }).index('by_endpoint', ['endpoint']),

  // One row per account on a platform that reads it only once the operator lets it (shared `CONNECTED_PLATFORMS`).
  // Kept apart from accounts, so no query that lists accounts ever sends a token to the studio.
  connections: defineTable({
    accountId: v.id('accounts'),
    status: connectionStatusValidator,
    // Connected in mock mode: no token was exchanged, and the mock reader reads as if it were.
    mock: v.boolean(),
  }).index('by_account', ['accountId']),

  // A key the operator brought for a real provider (shared provider-keys.ts, ADR 0005), one row per key. Only internal
  // functions read the value; the studio sees whether it is set and its last characters.
  providerKeys: defineTable({
    name: providerKeyValidator,
    value: v.string(),
    setAt: v.number(),
  }).index('by_name', ['name']),

  // Someone the listener found stuck with one of the sponsor's competitors, for the operator to write to by hand
  // (shared switchers.ts, ADR 0007); one row per account and thread.
  switchers: defineTable({
    accountId: v.id('accounts'),
    // The platform's id of the post that says so.
    externalId: v.string(),
    url: v.string(),
    title: v.union(v.string(), v.null()),
    text: v.string(),
    author: v.object({ handle: v.string(), name: v.string() }),
    community: v.union(v.string(), v.null()),
    stuckWith: stuckWithValidator,
    postedAt: v.number(),
    foundAt: v.number(),
    status: switcherStatusValidator,
    // When the operator said they wrote to them, or let them go.
    decidedAt: v.optional(v.number()),
    // The message the writer drafted when the operator asked, for them to send by hand; absent until they ask.
    message: v.optional(v.object({ text: v.string(), draftedAt: v.number() })),
    mock: v.boolean(),
  })
    .index('by_account_external', ['accountId', 'externalId'])
    .index('by_status', ['status', 'foundAt']),

  // A subreddit, Hacker News or a forum's category where an account takes part: met by the listener, with its rules
  // as last read.
  communities: defineTable({
    accountId: v.id('accounts'),
    // As its platform names it: `n8n` for r/n8n, `Ask HN` on Hacker News (shared `communityLabel`).
    name: v.string(),
    rulesText: v.string(),
    // The classifier's read of the rules, and why.
    selfPromotion: selfPromotionValidator,
    reason: v.string(),
    rulesReadAt: v.number(),
  }).index('by_account_name', ['accountId', 'name']),

  checklistItems: defineTable({
    accountId: v.id('accounts'),
    title: v.string(),
    why: v.string(),
    status: checklistStatusValidator,
    action: v.optional(checklistActionValidator),
    createdAt: v.number(),
    doneAt: v.optional(v.number()),
  })
    .index('by_status', ['status'])
    .index('by_account_status', ['accountId', 'status']),

  jobs: defineTable({
    kind: jobKindValidator,
    role: agentRoleValidator,
    status: jobStatusValidator,
    accountId: v.id('accounts'),
    result: v.optional(v.any()),
    error: v.optional(v.string()),
    attempts: v.number(),
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    // The request whose answer a listen job hears: a sweep the extension read (core/listening.ts). Absent on every other job.
    requestId: v.optional(v.id('requests')),
  })
    .index('by_status', ['status'])
    .index('by_account', ['accountId'])
    // The account's newest job of one kind, such as its last voice learned, however many other jobs came since.
    .index('by_account_kind', ['accountId', 'kind']),

  // Work only the extension can do, in the operator's Chrome (shared requests.ts, ADR 0009, decision 3): one row per
  // request, claimed once and answered with a checked result.
  requests: defineTable({
    accountId: v.id('accounts'),
    ask: requestAskValidator,
    status: requestStatusValidator,
    createdAt: v.number(),
  })
    .index('by_status', ['status.kind', 'createdAt'])
    .index('by_account_status', ['accountId', 'status.kind']),

  // The extension the operator connected (ADR 0009, decision 4): one row, holding the hash of the token the studio
  // showed once, and when the extension last asked for work.
  // The studio that may press Submit (ADR 0009, decision 5): one row, holding the hash of the key the first studio
  // claimed and keeps in its own browser storage. A page on another site cannot read that key, so it cannot post.
  studio: defineTable({
    keyHash: v.string(),
    createdAt: v.number(),
  }),

  extension: defineTable({
    tokenHash: v.string(),
    createdAt: v.number(),
    lastClaimAt: v.optional(v.number()),
  }),
})
