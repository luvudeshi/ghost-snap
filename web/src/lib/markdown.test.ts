import { describe, expect, it } from 'vitest'
import { parseBlocks } from './markdown'

describe('parseBlocks', () => {
  it('splits headings, paragraphs, lists and tables', () => {
    const md = '# Title\n\n## Data\nLine one\nline two.\n- a\n- b\n  more\n\n| Use | Weeks |\n|---|---|\n| Train | 1–14 |\n| **Test** | **17–18** |\nAfter.\n'
    expect(parseBlocks(md)).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'heading', level: 2, text: 'Data' },
      { kind: 'para', text: 'Line one line two.' },
      { kind: 'list', items: ['a', 'b more'] },
      { kind: 'table', head: ['Use', 'Weeks'], rows: [['Train', '1–14'], ['**Test**', '**17–18**']] },
      { kind: 'para', text: 'After.' },
    ])
  })
  it('starts a new list after a blank line', () => {
    expect(parseBlocks('- a\n\n- b')).toEqual([
      { kind: 'list', items: ['a'] },
      { kind: 'list', items: ['b'] },
    ])
  })
})
