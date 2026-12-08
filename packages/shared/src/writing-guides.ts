/**
 * A writing guide (CONTEXT.md, "Writing guide"; ADR 0016): the operator's
 * own rules for one kind of draft, kept on the workspace and read by the
 * writer, and by the judge where one reads that kind. Stepradar ships one
 * of each, which the operator may replace with their own; code's checks
 * and the ground rules win over either.
 */

export const WRITING_GUIDE_KINDS = [
  'backlink_request',
  'site_answer',
  'switcher_message',
  'prospect_message',
  'reply',
  'comment_answer',
] as const
export type WritingGuideKind = (typeof WRITING_GUIDE_KINDS)[number]

/** A guide's name and what it covers, as the Settings page shows them. */
export const WRITING_GUIDE_LABELS: Record<WritingGuideKind, { title: string; covers: string }> = {
  backlink_request: { title: 'Backlink requests', covers: 'The first email to a backlink’s site, the follow-up and asking back.' },
  site_answer: { title: 'Answers to sites', covers: 'Your answer once a backlink’s site wrote back.' },
  switcher_message: { title: 'Messages to switchers', covers: 'The private message to someone stuck with a competitor.' },
  prospect_message: { title: 'Messages to prospects', covers: 'The first email to an organization that may need your product.' },
  reply: { title: 'Replies', covers: 'A reply to a thread an account heard.' },
  comment_answer: { title: 'Answers to comments', covers: 'An answer to a comment under an account’s item.' },
}

/** The longest guide: room for a full guide with an example, short of crowding out the thread or the page. */
export const WRITING_GUIDE_MAX = 10_000

/** Why the operator's text cannot be kept as a guide, or null when it can. */
export function writingGuideProblem(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed === '') return 'Write the guide, or go back to Stepradar’s.'
  if (trimmed.length > WRITING_GUIDE_MAX)
    return `Keep a guide to ${WRITING_GUIDE_MAX.toLocaleString('en')} characters; this one is ${trimmed.length.toLocaleString('en')}.`
  return null
}

/** The guides as a workspace keeps them: one per kind the operator wrote their own for. */
export type WritingGuides = Partial<Record<WritingGuideKind, string>>

/** The guide the writer reads for a kind of draft: the operator's own, or Stepradar's. */
export function writingGuideFor(guides: WritingGuides | undefined, kind: WritingGuideKind): string {
  return guides?.[kind] ?? DEFAULT_WRITING_GUIDES[kind]
}

/** Stepradar's guides, sponsor-free: "the product" is whatever the workspace promotes. */
export const DEFAULT_WRITING_GUIDES: Record<WritingGuideKind, string> = {
  backlink_request: `Rules for a backlink request

1. Short and to the point
An editor should know in ten seconds who writes, which page it is about and what is asked. About 60 to 100 words, short paragraphs, no bullet points. Plain and friendly, one person writing to another. Cut every sentence the editor does not need to say yes or no.

2. Open with who you are and why you write
The first sentence says you build the product and names their page by its title, with its address: "I'm building [Product], and I'd like to suggest it for your list "[title]": [page address]". No "I hope this email finds you well", "I came across your website", "possible collaboration" or praise.

3. One sentence on the product, one on where it fits
What it does for the readers of this page, in plain words, then where it would sit: the section, the list, the entry beside it. That place shows the page was read. Never describe the page back to its editor, and never make up a detail of it. No feature lists, no "all-in-one", "game-changing" or "seamlessly".

4. One easy question
"Would you be open to adding it?" Then offer the rest instead of writing it: "I'm happy to send a short overview." with the product's link. It is a suggestion, never a demand for a link.

5. Lines that stay the same
Each is a paragraph of its own, word for word:

We also have an affiliate program if that's something you're interested in: [link]

If someone else looks after this page, could you forward this to them? And if it's not a fit, just let me know.

The first only where there is an affiliate program, with no figures or terms. Then "Best,".

6. Honest
Never pose as a customer, a reviewer or a third party. Claim nothing you cannot show.

7. The subject
Plain and about their page: "[Product] for your list of intake tools".

8. The follow-up and asking back
A follow-up is two or three sentences in the same thread: name the page, give one reason it fits, close with the way to say no. Asking back thanks them for having listed the product, says plainly what is gone, and asks whether they would put it back.

9. Final check
Could this email go to another site with only the title changed? Then say more exactly where it fits. Is there a sentence the editor would skip? Then cut it.`,

  site_answer: `Rules for answering a site that wrote back

1. Answer what they wrote, first. They are already talking to you: no pitch again, no greeting paragraph.
2. Short: about 40 to 120 words, in the same thread, matching their tone and length.
3. Thank them once, plainly, when they agreed or helped. Never gush.
4. They agreed: give exactly what a listing needs (the product's name, its link, one plain sentence on what it does for their readers) and ask whether they need anything else, such as a logo or a short description.
5. They asked a question: answer it directly. Where you do not know, say you will check and come back.
6. They want payment or a link exchange: decline kindly in a sentence, with no lecture. If there is an affiliate program, it may be offered as the one thing on the table.
7. They offered a guest post: say yes gladly, ask for their guidelines, and suggest two topics their readers need.
8. Never pressure, never repeat the first email, never invent product facts.
9. End with a short, warm line and "Best,".`,

  switcher_message: `Rules for a message to someone stuck with a competitor

1. They did not ask to hear from you. Earn the message in the first sentence: name what they wrote and what they are stuck on.
2. Help first: one concrete thing they could try now, even without the product.
3. Then say you build the product, and in one or two sentences how it handles exactly what they are stuck on. No feature list.
4. Never a word against the product they use. No claims you cannot back, no link unless they ask, no call to book.
5. Ask one low-pressure question: whether they want to hear more, or whether it would help.
6. About 50 to 110 words, plain and friendly, like one person writing to another.
7. Final check: would you be glad to get this message? If it reads like outreach, cut it down.`,

  prospect_message: `Rules for a first email to an organization

1. Style
Write like one founder writing to one person at one organization: friendly, plain, short, in the language of the organization's site. No corporate language, no marketing words, no generic AI phrasing.

2. Earn the first sentence
Open with something specific their own page says that ties their work to the problem the product solves: a process they describe, a form they ask people to fill in, a deadline they run. Never pretend to have read something you have not, and never open with "I hope this email finds you well" or "I came across your website".

3. The product, briefly
Say you build it ("I'm building [Product]"), and in one or two sentences what it would do for that work in particular. No feature list. No "revolutionary", "all-in-one" or "seamlessly".

4. No claims
Name no customers, users, results or savings you cannot show.

5. One low-pressure question
"Would it be worth a short look?", "Is this something you deal with?" Never ask for a meeting slot, never imply they owe you an answer.

6. Greeting and closing
Greet the person by first name when you know it, else a plain greeting. End with a line that lets them say no ("If it's not relevant, just let me know and I won't write again."), then the sign-off with no name after it.

7. Structure
Greeting, the specific opening, the product and why it fits their work, the question, the product's link, the closing. About 70 to 130 words, short paragraphs, no bullet points.

8. Final check
Would the person be glad to get it, even if they say no? Does it show their page was read? If it reads like a campaign, cut it down.`,

  reply: `Rules for a reply to a thread

1. Help first. Answer the question in the first sentence, then give the steps or the detail that makes it work.
2. Be concrete: name the setting, the node, the step. One good answer beats three vague ones.
3. Name the product only where it truly solves what the thread asks, after the help, with the affiliation line. Most replies do not name it.
4. Match the community: its rules, its words, its length. No links unless the thread asks for one.
5. No marketing words, no praise for the question, no sign-off.
6. Final check: would the thread's author be glad you answered, if the product were never named?`,

  comment_answer: `Rules for answering a comment under your post

1. It is a conversation: answer their point or question directly, in one to three sentences.
2. Thank them only when they added something, and say what.
3. Where they are right, say so plainly. Where they are wrong, correct it kindly with the reason.
4. Do not pitch the product again. Name it only when they asked about it.
5. Ask a question back only when the answer turns on a detail they left out.
6. Final check: does it read like the same person who wrote the post, talking to them?`,
}
