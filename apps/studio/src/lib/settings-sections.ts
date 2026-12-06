/** Settings' sections, each by the id the address opens it with (`/settings?id=claude-code`): the page's rows, and the links that lead to one. */
export const SETTINGS_SECTIONS = {
  session: 'claude-code',
  extension: 'chrome-extension',
  product: 'product',
  guides: 'writing-guides',
  competitors: 'competitor-communities',
} as const

export type SettingsSection = (typeof SETTINGS_SECTIONS)[keyof typeof SETTINGS_SECTIONS]
