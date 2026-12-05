import { BACKLINK_KIND_LABELS, BACKLINK_MESSAGE_LIMIT } from '@stepradar/shared'
import { z } from 'zod'
import { memoryInstruction, pitchWords, toneInstruction, writerSystem } from './prompts'
import type { Model } from './model'
import type { BacklinkMessageBrief, BacklinkMessageJudgeBrief, BacklinkMessageJudgment } from './types'

/**
 * The writer's message to a backlink's site and the judge's read of it
 * (ADR 0014, decisions 5 and 8), on the operator's Claude session. Code
 * checks the links, the length, the affiliation line and how alike it is to
 * earlier messages, and adds the line that lets the site say no.
 */

const messageSchema = z.object({ message: z.string() })

/** The page as both prompts say it: its address and title, what it is, who reads it and where the sponsor would sit. */
function pageBlock(page: BacklinkMessageBrief['page']): string {
  return [
    `<page url="${page.url}">`,
    `Title: ${page.title}`,
    `What it is: ${BACKLINK_KIND_LABELS[page.kind]}`,
    `Who reads it and what they need: ${page.readers}`,
    page.where === '' ? '' : `Where the product would sit: ${page.where}`,
    page.competitorsNamed.length > 0 ? `Products it names: ${page.competitorsNamed.join(', ')}` : '',
    page.earnsCommissions ? 'It says it earns commissions from what it names.' : '',
    '</page>',
  ]
    .filter(Boolean)
    .join('\n')
}

function offerInstruction(brief: BacklinkMessageBrief): string {
  if (brief.affiliateProgram === null) return 'Offer nothing in return: there is no affiliate program.'
  return `Leave the affiliate program out, and never name a commission: a paragraph stating it as ${brief.sponsorName}'s program does is added after your text.`
}

export async function writeBacklinkMessage(model: Model, brief: BacklinkMessageBrief): Promise<string> {
  const parsed = await model.parse({
    purpose: "write a message to a page's editor",
    schema: messageSchema,
    system: writerSystem(brief.account),
    prompt: [
      `Your operator asked you to draft an email to the editor of this page, which they will read, change and send from their own mailbox. They write to each site once.`,
      pageBlock(brief.page),
      `Your operator builds ${brief.sponsorName}: ${pitchWords(brief.sponsorPitch)}.`,
      `Open with the page by its title and where ${brief.sponsorName} would sit on it. Then say "${brief.affiliationLine}" as written, and in a sentence what ${brief.sponsorName} does for that page's readers. Ask once whether they would consider adding it.`,
      offerInstruction(brief),
      'Ask for nothing else in return: no link exchange, no paid or followed link, no guest post.',
      `Claim no customers, users, traffic or results. Say nothing against ${brief.page.competitorsNamed.length > 0 ? brief.page.competitorsNamed.join(', ') : 'any other product'}.`,
      `Link ${brief.sponsorUrl} and nothing else. Leave out any line about not writing again: one is added at the end.`,
      'Speak only as the account: never as a customer, a reviewer or someone who happened to find a product.',
      toneInstruction(brief.account),
      memoryInstruction(brief.memory),
      `At most ${BACKLINK_MESSAGE_LIMIT} characters, plain text, no subject line, no formatting, no sign-off placeholder.`,
      brief.problems.length > 0 ? `Your last draft fell short. Fix every one of these:\n- ${brief.problems.join('\n- ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
  })
  return parsed.message.trim()
}

const judgmentSchema = z.object({
  namesPageAndPlace: z.boolean(),
  saysWhatItDoesForReaders: z.boolean(),
  oneToOne: z.boolean(),
  asksNothingElse: z.boolean(),
  claimsNothing: z.boolean(),
  fix: z.string(),
})

const JUDGE_SYSTEM = [
  'You are the editor of a page that lists tools. You get many emails asking to be added, and answer few: the ones written for your page by someone who read it.',
  'Read the draft as you would read it in your inbox, and answer:',
  '- namesPageAndPlace: it names your page and where the product would sit on it, so you know it was read.',
  '- saysWhatItDoesForReaders: it says in plain words what the product does for your readers in particular.',
  '- oneToOne: it reads like one person writing to you, not a template sent to many.',
  '- asksNothingElse: it asks for no link exchange, paid or followed link or guest post, and offers no payment for the link itself.',
  '- claimsNothing: it claims no customers, users, traffic or results, and says nothing against another product.',
  '- fix: when any is false, what the writer should change, in a sentence or two; otherwise empty.',
].join('\n')

export async function judgeBacklinkMessage(model: Model, brief: BacklinkMessageJudgeBrief): Promise<BacklinkMessageJudgment> {
  const parsed = await model.parse({
    purpose: "judge a message to a page's editor",
    schema: judgmentSchema,
    system: JUDGE_SYSTEM,
    prompt: [
      `The message is about ${brief.sponsorName}.`,
      brief.affiliateProgram === null
        ? ''
        : `A paragraph offering ${brief.sponsorName}'s affiliate program as it is stated (${brief.affiliateProgram.commission}) follows the draft: that is expected and is no payment for the link itself.`,
      pageBlock(brief.page),
      `<draft>\n${brief.draft}\n</draft>`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  })
  const { namesPageAndPlace, saysWhatItDoesForReaders, oneToOne, asksNothingElse, claimsNothing, fix } = parsed
  const passes = namesPageAndPlace && saysWhatItDoesForReaders && oneToOne && asksNothingElse && claimsNothing
  if (!passes && fix.trim() === '') throw new Error('The judge failed the message without saying what to fix')
  return { passes, fix: fix.trim() }
}
