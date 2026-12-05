import type { SegmentText, SponsorProduct, SponsorProfile } from '@stepradar/shared'

/**
 * What the operator's Claude session is asked about prospects (ADR 0020):
 * the segments to propose, each page a prospect pass read, who to write to
 * at a kept organization, and the email to it with the judge's read. Code
 * decides what is kept and checks every address against what the site
 * publishes; the session only reads and writes.
 */

/** A segment as every prospect ask reads it: who the organizations are and why they need the sponsor, in which language. */
export interface SegmentBrief {
  who: string
  need: string
  /** The language's name in English ("Norwegian"), as the session writes in it. */
  language: string
}

/** What Claude reads to propose segments: the product, its website read once, its profile and the segments saved now. */
export interface SegmentsBrief extends SponsorProduct {
  profile: SponsorProfile
  page: string | null
  saved: SegmentText[]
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
 * The session's read of one page (`readProspects`): whether it is an
 * organization's own site, never an article, list, directory or vendor's
 * page about such organizations; its name and what it does; whether it
 * sells a rival of the sponsor; and how likely it is to have the problem
 * the segment names, with why, from what the page says.
 */
export interface ProspectPageRead {
  ownSite: boolean
  name: string
  does: string
  sellsRival: boolean
  fit: number
  why: string
}

/** What the session reads to pick who to write to at a kept organization: its pages' text and every address they publish. */
export interface ProspectContactBrief {
  sponsorName: string
  segment: SegmentBrief
  organization: string
  pages: { url: string; text: string }[]
  addresses: string[]
}

/**
 * The session's pick (ADR 0020, decision 5): the person whose role fits
 * the segment's need, as the pages give them, or null; and the
 * organization's own address for general contact, or null. Code keeps
 * either only when its address is among the published ones.
 */
export interface ProspectContactPick {
  person: { name: string; role: string; address: string } | null
  general: string | null
}

/** What the writer reads for a first email to a prospect, with the organization's page as read just before. */
export interface ProspectMessageBrief {
  organization: { name: string; does: string; why: string; url: string; pageText: string }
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
  proposeSegments(brief: SegmentsBrief): Promise<SegmentText[]>
  /** Each page, in order, PROSPECT_PAGES_PER_ASK at most. */
  readPages(brief: ProspectPagesBrief): Promise<ProspectPageRead[]>
  pickContact(brief: ProspectContactBrief): Promise<ProspectContactPick>
  writeMessage(brief: ProspectMessageBrief): Promise<ProspectMessageDraft>
  judgeMessage(brief: ProspectJudgeBrief): Promise<ProspectJudgment>
}
