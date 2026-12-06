import type {
  ProposedSegment,
  SegmentAngle,
  SegmentJudged,
  SegmentResults,
  SegmentText,
  SponsorProduct,
  SponsorProfile,
} from '@stepradar/shared'

/**
 * What the operator's Claude session is asked about prospects (ADR 0020,
 * ADR 0021): the segments an explorer proposes from one angle and the
 * judge's read of them all, the segment chat's answers (ADR 0022), each page
 * a prospect pass read, the judge's
 * read of the pages that fit, the people to write to at a kept
 * organization, and the email to it with its judge's read. Code decides
 * what is kept and checks every quote and address against what the site
 * publishes; the session only reads and writes.
 */

/** A segment as every prospect ask reads it: who the organizations are and why they need the sponsor, in which language, with what it says of their pages, who to write to and how. */
export interface SegmentBrief {
  who: string
  need: string
  /** The language's name in English ("Norwegian"), as the session writes in it. */
  language: string
  signs: string[]
  writeTo: string
  approach: string
}

/** A segment the operator keeps, as a research and the segment chat read it: its text and what came of its prospects so far (ADR 0022, decision 4). */
export type SavedSegment = SegmentText & { results: SegmentResults }

/** What a segment research reads: the product, its website read once, its profile and the segments saved now. */
export interface SegmentsBrief extends SponsorProduct {
  profile: SponsorProfile
  page: string | null
  saved: SavedSegment[]
}

/**
 * What one turn of the segment chat reads (ADR 0022, decision 1): what a
 * research reads, the proposed segments that wait, the turns answered before,
 * and the operator's message.
 */
export interface SegmentChatBrief extends SegmentsBrief {
  proposed: ProposedSegment[]
  turns: { operator: string; claude: string }[]
  message: string
}

/**
 * Claude's answer to one turn (ADR 0022, decisions 1 and 2): what it says,
 * the questions it asks back, and the segments it proposes, each made to fit
 * (shared `fitProposedSegment`) and judged by itself; `revises` is the place
 * among `proposed` of the one it replaces, or null for a new one. `drop`
 * holds the places among `proposed` of the ones the operator asked to drop.
 */
export interface SegmentChatAnswer {
  message: string
  questions: string[]
  segments: { segment: ProposedSegment; revises: number | null }[]
  drop: number[]
}

/** What one explorer reads: the research's brief and the angle it starts from. */
export interface SegmentsExploreBrief extends SegmentsBrief {
  angle: SegmentAngle
}

/** What the judge of a research reads: the brief and every explorer's candidates together. */
export interface SegmentsJudgeBrief extends SegmentsBrief {
  candidates: SegmentText[]
}

/** The judge's read of one candidate worth proposing, by its place among the candidates; a candidate it leaves out is dropped. */
export interface SegmentVerdict extends SegmentJudged {
  candidate: number
}

/** The pages a prospect pass read for one segment, each as text. */
export interface ProspectPagesBrief {
  sponsorName: string
  sponsorPitch: string
  competitors: string[]
  segment: SegmentBrief
  pages: { url: string; text: string }[]
}

/**
 * A reader's read of one page (`readPages`): whether it is an
 * organization's own site, never an article, list, directory or vendor's
 * page about such organizations; its name and what it does; whether it
 * sells a rival of the sponsor; how likely it is to have the problem the
 * segment names, with why, from what the page says; and the evidence, the
 * page's own words that show the work (ADR 0021, decision 5).
 */
export interface ProspectPageRead {
  ownSite: boolean
  name: string
  does: string
  sellsRival: boolean
  fit: number
  why: string
  evidence: string
}

/** What the judge of a pass reads: the pages that fit, each with its reader's read and its text. */
export interface ProspectsJudgeBrief {
  sponsorName: string
  sponsorPitch: string
  segment: SegmentBrief
  organizations: { url: string; name: string; does: string; why: string; evidence: string; text: string }[]
}

/**
 * The judge's read of one page that fits (ADR 0021, decision 5): whether to
 * keep it, its fit, why it may need the sponsor in a sentence for the
 * operator (or why it is not kept), and the approach to it.
 */
export interface ProspectVerdict {
  keep: boolean
  fit: number
  why: string
  approach: string
}

/** What the session reads to say who to write to at a kept organization: its pages' text and every address they publish. */
export interface ProspectPeopleBrief {
  sponsorName: string
  segment: SegmentBrief
  organization: string
  pages: { url: string; text: string }[]
  addresses: string[]
}

/**
 * The session's read of who to write to (ADR 0021, decision 6): the people
 * whose role touches the work, best first, as the pages give them, each
 * with why them; and the organization's own address for general contact,
 * or null. Code keeps each only when its address is among the published
 * ones.
 */
export interface ProspectPeopleRead {
  people: { name: string; role: string; address: string; why: string }[]
  general: string | null
}

/** What the writer reads for a first email to a prospect, with the organization's page as read just before. */
export interface ProspectMessageBrief {
  /** `approach` is the judge's, null on a prospect kept before ADR 0021. */
  organization: { name: string; does: string; why: string; url: string; pageText: string; approach: string | null }
  /** The person greeted by name, or null when the email goes to the organization's address or form. */
  person: { name: string; role: string } | null
  segment: SegmentBrief
  sponsorName: string
  sponsorUrl: string
  sponsorPitch: string
  /** The operator's writing guide for messages to prospects (shared `writingGuideFor`). */
  guide: string
  problems: string[]
}

export interface ProspectMessageDraft {
  subject: string
  text: string
}

/** The judge's read of a draft as the person it goes to would read it. */
export interface ProspectJudgeBrief {
  brief: ProspectMessageBrief
  draft: ProspectMessageDraft
}

export interface ProspectJudgment {
  passes: boolean
  fix: string
}

export interface ProspectProvider {
  readonly name: string
  /** The segments one explorer proposes from its angle, each made to fit (shared `fitProposedSegment`). */
  exploreSegments(brief: SegmentsExploreBrief): Promise<SegmentText[]>
  /** The candidates worth proposing, each once. */
  judgeSegments(brief: SegmentsJudgeBrief): Promise<SegmentVerdict[]>
  /** The answer to the operator's message in the segment chat. */
  chatAboutSegments(brief: SegmentChatBrief): Promise<SegmentChatAnswer>
  /** Each page, in order, PROSPECT_PAGES_PER_ASK at most. */
  readPages(brief: ProspectPagesBrief): Promise<ProspectPageRead[]>
  /** Each organization, in order. */
  judgeProspects(brief: ProspectsJudgeBrief): Promise<ProspectVerdict[]>
  readPeople(brief: ProspectPeopleBrief): Promise<ProspectPeopleRead>
  writeMessage(brief: ProspectMessageBrief): Promise<ProspectMessageDraft>
  judgeMessage(brief: ProspectJudgeBrief): Promise<ProspectJudgment>
}
