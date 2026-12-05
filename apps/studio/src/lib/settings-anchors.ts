/** Where Settings' cards for what Stepradar works with sit (`/settings#claude-code`), for the links that lead to them. */
export const SETTINGS_ANCHORS = { session: 'claude-code', extension: 'chrome-extension' } as const

export type SettingsAnchor = (typeof SETTINGS_ANCHORS)[keyof typeof SETTINGS_ANCHORS]
