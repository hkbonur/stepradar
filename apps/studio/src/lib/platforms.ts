import { PLATFORMS, PLATFORM_KIND_LABELS } from '@stepradar/shared'

/**
 * The platforms by name for a sentence: "Reddit and product forums" where
 * Stepradar works on both, "Reddit or a product forum" where an account is
 * on one. Every forum is its own site, so
 * forums are named as a kind.
 */
export function platformsInWords(type: 'conjunction' | 'disjunction'): string {
  const forums = type === 'conjunction' ? 'product forums' : 'a product forum'
  const names = PLATFORMS.map((platform) => (platform === 'forum' ? forums : PLATFORM_KIND_LABELS[platform]))
  return new Intl.ListFormat('en-GB', { style: 'long', type }).format(names)
}
