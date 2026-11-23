import { PLATFORMS, type Platform, type PlatformPlace } from '@stepradar/shared'
import { query } from '../_generated/server'
import { providersMode } from '../lib/env'
import { capabilitiesOf, realReader } from '../providers/platforms'
import { jobRowOf } from '../core/jobs'

/** A placeholder forum the Providers page builds the forum reader at, to say what it reads on Discourse; it is never read. */
const SHOWN_FORUM = { origin: 'https://forum.example.com', name: 'A Discourse forum', software: 'discourse' } as const

/** Where the Providers page builds a platform's reader: the platform, or for a forum the placeholder. */
function shownPlace(platform: Platform): PlatformPlace {
  return platform === 'forum' ? { platform, forum: SHOWN_FORUM } : { platform }
}

/**
 * The Providers page: what runs mock, what runs real, and what each
 * platform's reader can do. Stepradar holds no keys (ADR 0010).
 */
export const status = query({
  args: {},
  handler: async (ctx) => {
    const recentJobs = (await ctx.db.query('jobs').order('desc').take(30)).map(jobRowOf)
    return {
      mode: providersMode(),
      providers: [
        { name: 'llm', real: 'Your Claude session', hasReal: true },
        { name: 'classifier', real: 'Your Claude session', hasReal: true },
        ...PLATFORMS.map((platform) => {
          if (platform === 'reddit') {
            return {
              name: `reader: ${platform}`,
              real: "Stepradar's extension, in your Chrome: a subreddit's new posts and its rules",
              hasReal: true,
            }
          }
          const reader = realReader(shownPlace(platform))
          const reads = capabilitiesOf(reader)
          const elsewhere = platform === 'forum' ? '; a forum on other software is read by hand' : ''
          return {
            name: `reader: ${platform}`,
            real: reads.length === 0 ? 'none: every step is manual' : `${reader.name}: ${reads.join(', ')}${elsewhere}`,
            hasReal: reads.length > 0,
          }
        }),
        { name: 'site', real: "The product's website, read once for a profile proposal", hasReal: true },
      ],
      recentJobs,
    }
  },
})
