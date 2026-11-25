import { describe, expect, it } from 'vitest'
import { extensionFolder, pluginInstall } from './plugin-install'

describe('pluginInstall', () => {
  it('names the folder Stepradar is in when it is known', () => {
    expect(pluginInstall('/Users/ada/git/stepradar')).toEqual({
      commands: ['claude plugin marketplace add /Users/ada/git/stepradar', 'claude plugin install stepradar@stepradar'],
      named: true,
    })
  })

  it('quotes a folder a shell would split or read', () => {
    expect(pluginInstall("/Users/ada/My Projects/ada's stepradar").commands[0]).toBe(
      "claude plugin marketplace add '/Users/ada/My Projects/ada'\\''s stepradar'"
    )
  })

  it('names ./ when the folder is not known, to run from it', () => {
    expect(pluginInstall(null)).toEqual({
      commands: ['claude plugin marketplace add ./', 'claude plugin install stepradar@stepradar'],
      named: false,
    })
  })
})

describe('extensionFolder', () => {
  it('names the built extension in the folder Stepradar is in, or relative to it', () => {
    expect(extensionFolder('/Users/ada/git/stepradar')).toBe('/Users/ada/git/stepradar/apps/extension/dist')
    expect(extensionFolder('/Users/ada/git/stepradar/')).toBe('/Users/ada/git/stepradar/apps/extension/dist')
    expect(extensionFolder(null)).toBe('apps/extension/dist')
  })
})
