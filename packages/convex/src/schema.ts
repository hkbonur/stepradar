import { defineSchema, defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  postedValidator,
  discussionPostValidator,
  draftBriefValidator,
  draftAskStatusValidator,
  draftChatAnswerValidator,
  agentRoleValidator,
  heardFitValidator,
  stuckWithValidator,
  switcherStatusValidator,
  selfPromotionValidator,
  commentStatusValidator,
  jobKindValidator,
  jobStatusValidator,
  memoryKindValidator,
  forumValidator,
  platformValidator,
  replyOriginValidator,
  googlePlaceValidator,
  replyStatusValidator,
  replyThreadValidator,
  sponsorProfileValidator,
  askModelValidator,
  askedBackValidator,
  skipWhyValidator,
  requestAskValidator,
  requestStatusValidator,
  listenPlaceValidator,
  competitorSiteValidator,
  competitorQuestionOutcomeValidator,
  competitorPassValidator,
  affiliateProgramValidator,
  aiAnswerPassValidator,
  aiOverviewValidator,
  backlinkPassValidator,
  proposedSegmentValidator,
  segmentJudgedValidator,
  segmentResearchValidator,
  segmentChatAnswerValidator,
  backlinkStatusValidator,
  backlinkResultOutcomeValidator,
  keptBacklinkValidator,
  draftedMessageValidator,
  siteAnswerValidator,
  trafficRankValidator,
  writingGuidesValidator,
  keptProspectValidator,
  prospectStatusValidator,
  prospectResultOutcomeValidator,
} from './lib/validators'

export default defineSchema({
  // One workspace today (the operator's). Accounts belong to it so a later
  // multi-tenant Stepradar needs no migration.
  workspaces: defineTable({
    sponsorName: v.string(),
    sponsorUrl: v.string(),
    // What the product does, in one sentence the writer says in its own words when an account mentions it.
    sponsorPitch: v.string(),
    // What people call what the product does and what they compare it with (CONTEXT.md, "Product profile").
    sponsorProfile: sponsorProfileValidator,
    // The IANA timezone of the operator's computer, as the studio's browser reports it: the reply budget counts from its midnight.
    timezone: v.string(),
    // What the workspace looks up in Google's results for backlinks (ADR 0014, decision 2), as the operator saved them
    // (shared `backlinkSearchesProblem`). Absent until they save some.
    backlinkSearches: v.optional(v.array(v.string())),
    // The sponsor's affiliate program, as it states it (ADR 0014, decision 5): a message to a backlink's site offers it as
    // stored. Absent until the operator gives its signup page and commission.
    affiliateProgram: v.optional(affiliateProgramValidator),
    // When each backlink search was last asked, so a pass asks the ones asked longest ago first (ADR 0014, decision 2).
    // A search never asked has no entry; absent until the first pass.
    backlinkSearchesAsked: v.optional(v.array(v.object({ search: v.string(), at: v.number() }))),
    // How the last backlink pass stands (ADR 0014, decision 7); absent until the first.
    backlinkPass: v.optional(backlinkPassValidator),
    // How the last segment research stands (ADR 0021, decision 1); absent until the first.
    segmentResearch: v.optional(segmentResearchValidator),
    // Domains whose pages said the site takes no submissions or link requests, never kept again (ADR 0014, decision 8).
    closedDomains: v.optional(v.array(v.string())),
    // What a customer would ask an AI assistant, as the operator saved them (ADR 0015, decision 2; shared
    // `aiQuestionsProblem`). Absent until they save some.
    aiQuestions: v.optional(v.array(v.string())),
    // How the last AI answer pass stands (ADR 0015, decision 7); absent until the first.
    aiAnswerPass: v.optional(aiAnswerPassValidator),
    // The operator's own writing guides (ADR 0016); absent until they write one, and Stepradar's are read.
    writingGuides: v.optional(writingGuidesValidator),
  }),

  // What the agents ask of a language model and the operator's Claude session answers (ADR 0010, decision 2): the
  // prompt, the JSON schema the answer must fit, and where it stands. The action that asked waits on its row.
  modelRequests: defineTable({
    purpose: v.string(),
    system: v.string(),
    prompt: v.string(),
    schema: v.string(),
    // The model the subagent that answers it runs on (ADR 0021, decision 7); absent, the session's own.
    model: v.optional(askModelValidator),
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
    handle: v.string(),
    // What the account talks about and who it talks to (CONTEXT.md, "Niche").
    niche: v.string(),
    // Who the account is and how it speaks (CONTEXT.md, "Tone"). Read by the writer.
    tone: v.string(),
    // How the account says it builds the sponsor (CONTEXT.md, "Affiliation line"); a draft naming the sponsor says it as written.
    affiliationLine: v.string(),
    // The one platform the account takes part on (CONTEXT.md, "Account").
    platform: platformValidator,
    // The forum a forum account takes part on, present on a forum account only: read through shared `placeOf`.
    forum: v.optional(forumValidator),
    // The daily reply budget (CONTEXT.md, "Reply budget"), REPLIES_PER_DAY_MIN to REPLIES_PER_DAY_MAX; zero turns listening off.
    repliesPerDay: v.number(),
    paused: v.boolean(),
    // The subreddits a Reddit account listens in, as the operator listed them (ADR 0009, decision 4): the extension
    // reads each on every sweep. Absent until the operator lists one.
    listensIn: v.optional(v.array(v.string())),
    // The account's own searches of its site (Reddit, X, LinkedIn), in that site's search words, asked as written after the
    // sponsor's name (shared `accountSearchQueries`). Absent while it searches by the product profile; empty asks the name alone.
    searches: v.optional(v.array(v.string())),
    createdAt: v.number(),
  })
    .index('by_workspace', ['workspaceId'])
    .index('by_platform', ['platform']),

  // The account's own items as its platform reader listed them (CONTEXT.md, "Item"), stored by the match
  // (core/match.ts): what the operator posted without a draft is kept here, so the account page's Posted list
  // shows it and the comment poll reads the comments under it. A reply that came from one points at it by its id. Read only.
  accountItems: defineTable({
    accountId: v.id('accounts'),
    // The platform's id of the item; unique per account.
    externalId: v.string(),
    parts: v.array(v.string()),
    postedAt: v.number(),
    // What it answers, as its platform writes the id; absent on an original.
    parentId: v.optional(v.string()),
    url: v.optional(v.string()),
    community: v.optional(v.string()),
  })
    .index('by_account_posted', ['accountId', 'postedAt'])
    .index('by_account_external', ['accountId', 'externalId']),

  // The account's rules and facts (shared memory.ts), the one list the writer reads, written by the operator on the
  // account's page. One the operator removes is deleted.
  memories: defineTable({
    accountId: v.id('accounts'),
    kind: memoryKindValidator,
    text: v.string(),
    createdAt: v.number(),
  }).index('by_account', ['accountId']),

  // Replies (shared replies.ts): one row per thread the listener heard, answered or passed
  // on. A written reply waits as a draft until the operator posts it by hand and says so, or presses Submit on Reddit. Never deleted.
  replies: defineTable({
    accountId: v.id('accounts'),
    origin: replyOriginValidator,
    // The platform's id of the post or comment it answers; one row per thread per account, so nothing is answered twice.
    inReplyTo: v.string(),
    thread: replyThreadValidator,
    // The name or phrase of the sponsor's profile the search found the thread by (a competitor, a search term); absent when none did.
    names: v.optional(v.string()),
    // Where Google shows a ranked thread (ADR 0018); absent on every other reply.
    google: v.optional(googlePlaceValidator),
    // The classifier's read of the post when the listener heard it; the writer spends the reply budget by it (shared `draftRank`).
    fit: heardFitValidator,
    status: replyStatusValidator,
    // The reply as written, then as the operator edited it; empty until the writer writes it, and on a post passed on.
    text: v.string(),
    // What the judge found the draft adds to its thread, in one sentence for the operator; absent on a draft written before replies were judged.
    judgeNote: v.optional(v.string()),
    // What the writer was shown of the thread's discussion (shared `keptDiscussion`): the comments the extension read
    // with a Reddit post as it was heard, or what a forum's reader read just before writing. Absent where nothing read
    // it, and on a reply heard before slice 65; empty where it was read and nobody had answered.
    discussion: v.optional(v.array(discussionPostValidator)),
    // Claude's brief on the draft (CONTEXT.md, "Brief", ADR 0012): made as the draft was written, or when the operator
    // asked; absent until one was made, and on every draft written before slice 65.
    brief: v.optional(draftBriefValidator),
    // Where the next brief stands while it is asked, or why it failed; absent once it is kept, and before it was asked.
    briefAsk: v.optional(draftAskStatusValidator),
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
  // reads it once, listed on the account page with why, where the operator can draft a reply anyway (core/dropped.ts).
  droppedThreads: defineTable({
    accountId: v.id('accounts'),
    // The platform's id of the post read: a forum reply as its topic and number, read once per account.
    externalId: v.string(),
    thread: replyThreadValidator,
    // The name or phrase of the sponsor's profile the search found it by; absent when none did.
    names: v.optional(v.string()),
    fit: heardFitValidator,
    // Why it was dropped, as the classifier's verdict says it (shared `fitVerdict`).
    reason: v.string(),
    // The comments read with it, as a reply keeps them, so a reply drafted anyway reads them too; absent where none were read.
    discussion: v.optional(v.array(discussionPostValidator)),
    droppedAt: v.number(),
    // Until when the listener leaves it unread (shared `DROPPED_KEEP_MS`); the next store of the account deletes it after.
    keepUntil: v.number(),
    mock: v.boolean(),
  })
    .index('by_account_external', ['accountId', 'externalId'])
    .index('by_account_dropped', ['accountId', 'droppedAt'])
    .index('by_account_keep', ['accountId', 'keepUntil']),

  // Someone's answer under one of the account's posts or replies (shared comments.ts).
  // A fresh one gets an answer: a reply whose inReplyTo is this comment's externalId.
  comments: defineTable({
    accountId: v.id('accounts'),
    // The platform's id of the comment; one row per comment per account.
    externalId: v.string(),
    // The account's item it answers, by the platform's id.
    inReplyTo: v.string(),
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
    // The comments under one of the account's items: the account page's Posted list.
    .index('by_account_parent', ['accountId', 'inReplyTo']),

  // Someone found stuck with one of the sponsor's competitors, for the operator to write to by hand (shared
  // switchers.ts, ADR 0007): by an account's listener, one row per account and thread, or in a competitor community,
  // with no account, one row per community and question (ADR 0011). Exactly one of the two is set.
  switchers: defineTable({
    // The account whose listener found them; absent on one found in a competitor community.
    accountId: v.optional(v.id('accounts')),
    // The competitor community they asked in; absent on one an account's listener found.
    competitorCommunityId: v.optional(v.id('competitorCommunities')),
    // The platform's id of the post that says so.
    externalId: v.string(),
    url: v.string(),
    title: v.union(v.string(), v.null()),
    text: v.string(),
    author: v.object({ handle: v.string(), name: v.string() }),
    community: v.union(v.string(), v.null()),
    stuckWith: stuckWithValidator,
    // Their own words that show it, as the classifier quoted them; absent on one found before slice 64.
    quote: v.optional(v.string()),
    // Their page on the site, where it has one and the account's platform does not say (a competitor community's).
    profileUrl: v.optional(v.string()),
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

  // A competitor's own help forum the workspace reads for switchers only (CONTEXT.md, "Competitor community", ADR
  // 0011): one row per site the operator turned on or off in Settings; a site with no row is off.
  competitorCommunities: defineTable({
    workspaceId: v.id('workspaces'),
    site: competitorSiteValidator,
    enabled: v.boolean(),
    // How its last pass ended; absent until the first.
    lastPass: v.optional(competitorPassValidator),
  }).index('by_site', ['site']),

  // A question a competitor community's pass read, once (core/competitors.ts): what became of it, so no pass reads it
  // again and Settings counts what was read and kept. Forgotten after COMPETITOR_QUESTIONS_KEPT_MS.
  competitorQuestions: defineTable({
    communityId: v.id('competitorCommunities'),
    // The site's id of the question.
    externalId: v.string(),
    outcome: competitorQuestionOutcomeValidator,
    readAt: v.number(),
  })
    .index('by_community_external', ['communityId', 'externalId'])
    .index('by_community_read', ['communityId', 'readAt']),

  // A page on someone else's site whose readers may need the sponsor (CONTEXT.md, "Backlink"; ADR 0014), kept by a
  // backlink pass with what Google, Tranco and the session's read said of it, for the operator to write to its site.
  backlinks: defineTable({
    workspaceId: v.id('workspaces'),
    ...keptBacklinkValidator.fields,
    status: backlinkStatusValidator,
    // The message the writer drafted when the operator asked, in the account's tone; absent until they ask.
    message: v.optional(draftedMessageValidator),
    // The one follow-up, drafted a week after contact with no answer, and when the operator sent it.
    followUp: v.optional(draftedMessageValidator),
    followedUpAt: v.optional(v.number()),
    // What the site wrote back, pasted by the operator, and the answer drafted to it.
    siteAnswer: v.optional(siteAnswerValidator),
    // The message asking a site that lost the sponsor to put it back, and when the operator sent it: once.
    askBack: v.optional(draftedMessageValidator),
    askedBack: v.optional(askedBackValidator),
    // Absent on backlinks kept before code read the profile's competitors on the page.
    competitorsOnPage: v.optional(v.array(v.string())),
    foundAt: v.number(),
    mock: v.boolean(),
  })
    .index('by_url', ['url'])
    .index('by_domain', ['domain'])
    .index('by_status', ['status.kind', 'foundAt']),

  // What Google's AI Overview told a signed-out visitor for one AI question at one pass (CONTEXT.md, "AI answer";
  // ADR 0015), with what code read it naming. Kept by question, newest last, for the AI answers page.
  aiAnswers: defineTable({
    workspaceId: v.id('workspaces'),
    question: v.string(),
    overview: aiOverviewValidator,
    readAt: v.number(),
    mock: v.boolean(),
  }).index('by_question', ['question', 'readAt']),

  // A ranked thread (CONTEXT.md, ADR 0018): a Reddit thread Google showed on its first page for a backlink search, or
  // an AI answer cited, kept for good by its post's id so the extension reads each once. `requestId` is the read_threads
  // request that reads it; null while no Reddit account reads it, so a later pass asks once one does. A row whose read
  // failed is deleted, so a later pass asks again.
  rankedThreads: defineTable({
    workspaceId: v.id('workspaces'),
    externalId: v.string(),
    url: v.string(),
    title: v.string(),
    google: googlePlaceValidator,
    foundAt: v.number(),
    requestId: v.union(v.id('requests'), v.null()),
  })
    .index('by_external', ['externalId'])
    .index('by_request', ['requestId']),

  // One kind of organization the sponsor is for (CONTEXT.md, "Segment"; ADR 0020, decision 2), as the operator saved it,
  // with its prospect searches in its language and its last prospect pass.
  segments: defineTable({
    workspaceId: v.id('workspaces'),
    who: v.string(),
    need: v.string(),
    // The language its searches and messages are written in (shared `SEGMENT_LANGUAGES`), and the country Google is asked from.
    language: v.string(),
    country: v.string(),
    searches: v.array(v.string()),
    // What an organization's page shows when it belongs, the role to write to, and how a first email opens (ADR 0021,
    // decision 3); absent on a segment saved before it, which says none (core/prospects.ts `segmentTextOf`).
    signs: v.optional(v.array(v.string())),
    writeTo: v.optional(v.string()),
    approach: v.optional(v.string()),
    // The research judge's likelihood and reason, on a segment kept from a proposal.
    judged: v.optional(segmentJudgedValidator),
    // How its last prospect pass stands; absent until the first. A pass reads the segment read longest ago.
    pass: v.optional(backlinkPassValidator),
    createdAt: v.number(),
  }).index('by_workspace', ['workspaceId']),

  // A segment the research or the segment chat proposed (CONTEXT.md, "Proposed segment"; ADR 0021, decision 2; ADR 0022,
  // decision 2), waiting for the operator to keep or drop it. Nothing is searched for it, and a new research replaces
  // the ones a research left.
  segmentProposals: defineTable({
    workspaceId: v.id('workspaces'),
    ...proposedSegmentValidator.fields,
    proposedAt: v.number(),
    // The turn of the segment chat that proposed or last revised it (ADR 0022, decision 2); absent on one a research
    // proposed, which the next research replaces.
    turnId: v.optional(v.id('segmentChatTurns')),
  }).index('by_workspace', ['workspaceId']),

  // A turn of the segment chat (CONTEXT.md, "Segment chat"; ADR 0022): the operator's message about which kinds of
  // organization to write to, and Claude's answer, which may ask back and propose segments. Ordered by when the
  // operator asked; one waits at a time (core/segmentChat.ts).
  segmentChatTurns: defineTable({
    workspaceId: v.id('workspaces'),
    message: v.string(),
    askedAt: v.number(),
    answer: segmentChatAnswerValidator,
  }).index('by_workspace', ['workspaceId', 'askedAt']),

  // An organization that may need the sponsor (CONTEXT.md, "Prospect"; ADR 0020), kept by a prospect pass for a segment,
  // with who to write to as its own site publishes it.
  prospects: defineTable({
    workspaceId: v.id('workspaces'),
    segmentId: v.id('segments'),
    ...keptProspectValidator.fields,
    status: prospectStatusValidator,
    // The email the writer drafted when the operator asked; absent until they ask.
    message: v.optional(draftedMessageValidator),
    foundAt: v.number(),
    mock: v.boolean(),
  })
    .index('by_url', ['url'])
    .index('by_domain', ['domain'])
    .index('by_segment', ['segmentId', 'foundAt'])
    .index('by_status', ['status.kind', 'foundAt']),

  // A result a prospect pass read, by its address, and what became of it (core/prospects.ts), so a pass reads only
  // what is new. Forgotten after BACKLINK_RESULTS_KEPT_MS, as a backlink pass's are.
  prospectResults: defineTable({
    workspaceId: v.id('workspaces'),
    url: v.string(),
    host: v.string(),
    title: v.string(),
    outcome: prospectResultOutcomeValidator,
    why: v.string(),
    readAt: v.number(),
  })
    .index('by_url', ['url'])
    .index('by_read', ['readAt']),

  // A result a backlink pass read, by its address, and what became of it (core/backlinks.ts), so a pass reads only
  // what is new. Forgotten after BACKLINK_RESULTS_KEPT_MS.
  backlinkResults: defineTable({
    workspaceId: v.id('workspaces'),
    url: v.string(),
    host: v.string(),
    title: v.string(),
    outcome: backlinkResultOutcomeValidator,
    // Why, in a few words: the session's reason, or what stopped the read.
    why: v.string(),
    readAt: v.number(),
  })
    .index('by_url', ['url'])
    .index('by_read', ['readAt']),

  // A domain's traffic rank as Tranco answered it (ADR 0014, decision 3), asked again after TRAFFIC_RANK_KEPT_MS. A
  // rank Tranco did not answer for is not kept.
  trafficRanks: defineTable({
    domain: v.string(),
    rank: trafficRankValidator,
    checkedAt: v.number(),
  }).index('by_domain', ['domain']),

  // A turn of a draft chat (CONTEXT.md, "Draft chat", ADR 0012): the operator's message about a reply draft that waits,
  // and Claude's answer, which may ask questions back or propose a revised draft the operator may use. Ordered by when
  // the operator asked; one waits at a time per draft (core/draftChat.ts).
  draftChatTurns: defineTable({
    accountId: v.id('accounts'),
    replyId: v.id('replies'),
    message: v.string(),
    // The draft as the operator's editor held it when they sent the message: Claude reads this one.
    draft: v.string(),
    askedAt: v.number(),
    answer: draftChatAnswerValidator,
  })
    .index('by_reply', ['replyId', 'askedAt'])
    .index('by_account', ['accountId']),

  // A subreddit or a forum's category where an account takes part: met by the listener, with its rules
  // as last read.
  communities: defineTable({
    accountId: v.id('accounts'),
    // As its platform names it: `n8n` for r/n8n, `Questions` on a forum (shared `communityLabel`).
    name: v.string(),
    rulesText: v.string(),
    // The classifier's read of the rules, and why.
    selfPromotion: selfPromotionValidator,
    reason: v.string(),
    rulesReadAt: v.number(),
  }).index('by_account_name', ['accountId', 'name']),

  // What the listener read and kept in one place on one day (shared `ListenPlace`): a community it reads, or a query of
  // Reddit's search. The account's page sums the last LISTEN_COUNTS_DAYS, so the operator sees where nobody is a
  // customer; kept here since a dropped thread is forgotten within days (core/listenCounts.ts).
  listenCounts: defineTable({
    accountId: v.id('accounts'),
    // The UTC midnight that starts the day.
    day: v.number(),
    place: listenPlaceValidator,
    read: v.number(),
    kept: v.number(),
  }).index('by_account_day', ['accountId', 'day']),

  jobs: defineTable({
    kind: jobKindValidator,
    role: agentRoleValidator,
    status: jobStatusValidator,
    accountId: v.id('accounts'),
    result: v.optional(v.any()),
    error: v.optional(v.string()),
    // The error is a refusal (lib/errors.ts): its words say what the operator can do, so the inbox shows it as a blocker.
    // Absent on a job that failed with a bug, and on every job failed before the inbox (docs/plan.md, slice 60).
    refused: v.optional(v.boolean()),
    attempts: v.number(),
    createdAt: v.number(),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    // The request whose answer the job hears: a sweep or the comments under a reply the extension read (core/requests.ts).
    // Absent on every other job.
    requestId: v.optional(v.id('requests')),
  })
    .index('by_status', ['status'])
    .index('by_account', ['accountId'])
    // The account's newest job of one kind, such as its last listen, however many other jobs came since.
    .index('by_account_kind', ['accountId', 'kind']),

  // Work only the extension can do, in the operator's Chrome (shared requests.ts, ADR 0009, decision 3): one row per
  // request, claimed once and answered with a checked result.
  requests: defineTable({
    // The account the request works for; absent on the workspace's own (a backlink pass's search_google, ADR 0014).
    accountId: v.optional(v.id('accounts')),
    ask: requestAskValidator,
    status: requestStatusValidator,
    createdAt: v.number(),
  })
    .index('by_status', ['status.kind', 'createdAt'])
    .index('by_account_status', ['accountId', 'status.kind'])
    // The account's requests of one kind, newest last: its posts, without the reads that pile up by the hour.
    .index('by_account_ask', ['accountId', 'ask.kind', 'createdAt']),

  // The studio that may press Submit (ADR 0009, decision 5): one row, holding the hash of the key the first studio
  // claimed and keeps in its own browser storage. A page on another site cannot read that key, so it cannot post.
  studio: defineTable({
    keyHash: v.string(),
    createdAt: v.number(),
  }),

  // The extension the operator connected (ADR 0009, decision 4): one row, holding the hash of the token the studio
  // showed once, and when the extension last asked for work.
  extension: defineTable({
    tokenHash: v.string(),
    createdAt: v.number(),
    lastClaimAt: v.optional(v.number()),
  }),

  // The operator's Claude session (ADR 0010, decision 2): one row, holding when its plugin last asked for an ask or
  // answered one, so the inbox can say whether a session listens (core/model.ts).
  session: defineTable({
    lastSeenAt: v.number(),
    // When the session last said the daily summary to the operator (core/summary.ts); absent before the first.
    summarySaidAt: v.optional(v.number()),
  }),
})
