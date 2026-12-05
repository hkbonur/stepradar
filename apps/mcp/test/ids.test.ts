import { describe, expect, it } from 'vitest'
import { ToolRefusal, checkedId } from '../src/ids'

describe('checkedId', () => {
  it('passes an id as Convex makes them', () => {
    expect(checkedId('jh777054tswjhrbn9b88jkmt398g6fvy', 'a reply', 'inbox')).toBe('jh777054tswjhrbn9b88jkmt398g6fvy')
  })

  it('refuses a title, a link or a short name in words the session can act on', () => {
    for (const raw of ['Need a form tool', 'https://reddit.com/r/n8n', 'r1', ' jh777054tswjhrbn9b88jkmt398g6fvy']) {
      expect(() => checkedId(raw, 'a reply', 'inbox')).toThrow(ToolRefusal)
    }
    expect(() => checkedId('r1', 'a reply', 'inbox')).toThrow('"r1" is not a reply id. Pass the id exactly as inbox gave it.')
  })
})
