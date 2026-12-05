import { describe, expect, it } from 'vitest'
import {
  affiliateProgramProblems,
  affiliateProgramText,
  backlinkSearchesProblem,
  mentionSearch,
  fitProposedBacklinkSearches,
  tidyAffiliateProgram,
  type AffiliateProgramText,
} from './backlinks'

const PROGRAM: AffiliateProgramText = {
  url: 'acme.example/affiliates',
  commission: '20% of each payment  for 12 months, on monthly plans only',
  offer: '',
  linkDomain: '',
}

describe('backlink searches', () => {
  it('refuses more than the workspace keeps, and one too long, after tidying', () => {
    expect(backlinkSearchesProblem(['best invoice apps', ' best invoice apps ', ''])).toBeNull()
    expect(backlinkSearchesProblem(Array.from({ length: 31 }, (_, index) => `search ${index}`))).toBe('Keep to 30 backlink searches.')
    expect(backlinkSearchesProblem(['x'.repeat(121)])).toMatch(/^Keep each backlink search to 120 characters/)
  })

  it('keeps the sponsor’s name in a proposal, since it finds the pages that name it, and cuts the rest to fit', () => {
    const proposed = [
      '"Acme" -site:acme.example',
      'best invoice apps',
      'x'.repeat(121),
      ...Array.from({ length: 20 }, (_, index) => `s ${index}`),
    ]
    const fitted = fitProposedBacklinkSearches(proposed)
    expect(fitted.slice(0, 2)).toEqual(['"Acme" -site:acme.example', 'best invoice apps'])
    expect(fitted).toHaveLength(15)
  })
})

describe('the affiliate program', () => {
  it('keeps the commission whole, the signup page with its scheme, and an empty optional field absent', () => {
    expect(affiliateProgramProblems(PROGRAM, 'https://acme.example')).toEqual([])
    expect(tidyAffiliateProgram(PROGRAM)).toEqual({
      url: 'https://acme.example/affiliates',
      commission: '20% of each payment for 12 months, on monthly plans only',
    })
  })

  it('needs a signup page and a commission', () => {
    expect(
      affiliateProgramProblems({ ...PROGRAM, url: '', commission: ' ' }, 'https://acme.example').map((problem) => problem.field)
    ).toEqual(['url', 'commission'])
  })

  it('keeps a network’s link domain bare, and refuses the sponsor’s own', () => {
    const network = { ...PROGRAM, linkDomain: 'https://www.Partners.Network.example/r/acme' }
    expect(tidyAffiliateProgram(network).linkDomain).toBe('partners.network.example')
    expect(affiliateProgramProblems({ ...PROGRAM, linkDomain: 'www.acme.example' }, 'https://acme.example')).toEqual([
      { field: 'linkDomain', message: 'Leave this empty: links on acme.example are your product’s own.' },
    ])
    expect(
      affiliateProgramProblems({ ...PROGRAM, linkDomain: 'not a domain' }, 'https://acme.example').map((problem) => problem.field)
    ).toEqual(['linkDomain'])
  })

  it('shows a stored program in its form, and a blank one before', () => {
    expect(affiliateProgramText(undefined)).toEqual({ url: '', commission: '', offer: '', linkDomain: '' })
    expect(affiliateProgramText({ url: 'https://a.example', commission: '10%', offer: '50% off' }).offer).toBe('50% off')
  })
})

describe('mentionSearch', () => {
  it('asks for the sponsor’s name off its own site, without www', () => {
    expect(mentionSearch('Formstep', 'https://www.formstep.io/affiliate/')).toBe('"Formstep" -site:formstep.io')
  })
})
