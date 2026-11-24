import { query } from '../_generated/server'
import { providersMode } from '../lib/env'
import { capabilitiesOf, realReader } from '../providers/platforms'
import { jobRowOf } from '../core/jobs'

/** A placeholder forum the Providers page builds the forum reader at, to say what it reads on Discourse; it is never read. */
const SHOWN_FORUM = { origin: 'https://forum.example.com', name: 'A Discourse forum', software: 'discourse' } as const

/**
 * The Providers page: what runs mock, what runs real, and what each
 * platform's reader can do. Stepradar holds no keys (ADR 0010).
 */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const recentJobs = (await ctx.db.query('jobs').order('desc').take(30)).map(jobRowOf)
    const forumReader = realReader({ platform: 'forum', forum: SHOWN_FORUM })
    return {
      mode: providersMode(),
      providers: [
        { name: 'llm', real: 'Your Claude session', hasReal: true },
        { name: 'classifier', real: 'Your Claude session', hasReal: true },
        {
          name: 'reader: reddit',
          real: "Stepradar's extension, in your Chrome: a subreddit's new posts, its rules, and the comments under your replies",
          hasReal: true,
        },
        {
          name: 'reader: forum',
          real: `${forumReader.name}: ${capabilitiesOf(forumReader).join(', ')}; a forum on other software is read by hand`,
          hasReal: true,
        },
        { name: 'site', real: "The product's website, read once for a profile proposal", hasReal: true },
      ],
      recentJobs,
    }
  },
})
