import type { SegmentAngle, SegmentJudged, SegmentText, SponsorProduct, SponsorProfile } from '@stepradar/shared'

/**
 * What the operator's Claude session is asked about prospects (ADR 0020,
 * ADR 0021): the segments an explorer proposes from one angle and the
 * judge's read of them all, each page a prospect pass read, the judge's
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

/** What a segment research reads: the product, its website read once, its profile and the segments saved now. */
export interface SegmentsBrief extends SponsorProduct {
  profile: SponsorProfile
  page: string | null
  saved: SegmentText[]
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
  /** Each page, in order, PROSPECT_PAGES_PER_ASK at most. */
  readPages(brief: ProspectPagesBrief): Promise<ProspectPageRead[]>
  /** Each organization, in order. */
  judgeProspects(brief: ProspectsJudgeBrief): Promise<ProspectVerdict[]>
  readPeople(brief: ProspectPeopleBrief): Promise<ProspectPeopleRead>
  writeMessage(brief: ProspectMessageBrief): Promise<ProspectMessageDraft>
  judgeMessage(brief: ProspectJudgeBrief): Promise<ProspectJudgment>
}
