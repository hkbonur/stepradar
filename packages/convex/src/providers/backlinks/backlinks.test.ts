import { describe, expect, it } from 'vitest'
import { contactPagesOf, contactRoutesOn, saysNoSubmissions, sponsorOnPage } from './pageFacts'
import { rankOf } from './tranco'

const PAGE = `<html><body>
  <h1>The 9 best client portals for accountants</h1>
  <p>We tried Content Snare, TaxDome and formstep for document requests.</p>
  <a href="https://www.taxdome.com/?ref=list">TaxDome</a>
  <a href="/contact-us">Contact us</a>
  <a href="https://figsflow.com/write-for-us/">Write for us</a>
  <a href="https://other.example/about">About them</a>
  <a href="mailto:Hello@FigsFlow.com?subject=Hi">Email</a>
  <form action="/search"><input name="q"></form>
</body></html>`

describe('what code reads off a backlink’s page (ADR 0014, decision 4)', () => {
  it('names the sponsor as a word in any case, and links it only by its domain or the affiliate program’s', () => {
    expect(sponsorOnPage(PAGE, 'https://figsflow.com/top-10/', { name: 'Formstep', domains: ['formstep.io'] })).toEqual({
      link: null,
      names: true,
    })
    expect(sponsorOnPage(PAGE, 'https://figsflow.com/top-10/', { name: 'TaxDome', domains: ['taxdome.com'] })).toEqual({
      link: 'followed',
      names: true,
    })
    // Of several links to the sponsor, a followed one counts before one held back; rel words in any order.
    const held = '<a href="https://formstep.io/" rel="noopener nofollow">a</a><a href="https://formstep.io/x" rel="ugc nofollow">b</a>'
    expect(sponsorOnPage(held, 'https://a.example/', { name: 'Formstep', domains: ['formstep.io'] }).link).toBe('ugc')
    const both = `${held}<a href="https://www.formstep.io/">c</a>`
    expect(sponsorOnPage(both, 'https://a.example/', { name: 'Formstep', domains: ['formstep.io'] }).link).toBe('followed')
    expect(sponsorOnPage('<p>Formsteps ahead</p>', 'https://a.example/', { name: 'Formstep', domains: ['formstep.io'] }).names).toBe(false)
  })

  it('reads the addresses it publishes and a form with a field to write in, never a search box', () => {
    expect(contactRoutesOn(PAGE, 'https://figsflow.com/top-10/#x')).toEqual([
      { kind: 'email', address: 'hello@figsflow.com', foundOn: 'https://figsflow.com/top-10/' },
    ])
    expect(contactRoutesOn('<form><textarea name="m"></textarea></form>', 'https://figsflow.com/contact')).toEqual([
      { kind: 'form', url: 'https://figsflow.com/contact' },
    ])
  })

  it('reads contact from the site’s own pages, contact first, never another site’s', () => {
    expect(contactPagesOf(PAGE, 'https://figsflow.com/top-10/')).toEqual([
      { url: 'https://figsflow.com/contact-us', label: 'Contact' },
      { url: 'https://figsflow.com/write-for-us/', label: 'Write for us' },
    ])
  })

  it('hears a site that takes no submissions', () => {
    expect(saysNoSubmissions('Please note: we do not accept guest posts or link insertions.')).toBe(true)
    expect(saysNoSubmissions('We no longer accept submissions.')).toBe(true)
    expect(saysNoSubmissions('We accept guest posts on accounting topics.')).toBe(false)
  })
})

describe('a traffic rank from Tranco (ADR 0014, decision 3)', () => {
  it('takes the latest day’s rank, and outside the million when it lists none', () => {
    expect(
      rankOf([
        { date: '2026-12-02', rank: 3000 },
        { date: '2026-12-03', rank: 2912 },
      ])
    ).toEqual({ kind: 'ranked', rank: 2912 })
    expect(rankOf([])).toEqual({ kind: 'outside' })
  })
})
