import { describe, expect, it } from 'vitest'
import { filterRows, interval, intervalDomain, intervalSide, rankRows, reliabilityWord, sortRows, topBottom } from './leaderboard'
import { inlineSpans, sectionBullets } from './markdown'

const rows = [
  { nfl_id: 1, player_name: 'A One', player_position: 'CB', team: 'AAA', n: 30, raw: 0.9, cog_shrunk: 0.5, se: 0.2 },
  { nfl_id: 2, player_name: 'B Two', player_position: 'FS', team: 'BBB', n: 22, raw: -0.4, cog_shrunk: -0.1, se: 0.2 },
  { nfl_id: 3, player_name: 'C Three', player_position: 'CB', team: 'BBB', n: 40, raw: -1.2, cog_shrunk: -0.6, se: 0.1 },
  { nfl_id: 4, player_name: 'Broken', player_position: 'CB', team: 'AAA', n: 40, raw: 1, cog_shrunk: Number.NaN, se: 0.1 },
]

describe('leaderboard', () => {
  it('drops malformed rows and ranks by shrunk COG', () => {
    const r = rankRows(rows)
    expect(r.map((x) => x.nfl_id)).toEqual([1, 2, 3])
    expect(r.map((x) => x.rank)).toEqual([1, 2, 3])
    expect(rankRows(null)).toEqual([])
  })
  it('filters by position, team and name', () => {
    const r = rankRows(rows)
    expect(filterRows(r, { position: 'CB' }).map((x) => x.nfl_id)).toEqual([1, 3])
    expect(filterRows(r, { team: 'BBB', position: 'all' }).map((x) => x.nfl_id)).toEqual([2, 3])
    expect(filterRows(r, { query: 'thr' }).map((x) => x.nfl_id)).toEqual([3])
  })
  it('sorts numbers and strings both ways', () => {
    const r = rankRows(rows)
    expect(sortRows(r, 'n', 'desc').map((x) => x.nfl_id)).toEqual([3, 1, 2])
    expect(sortRows(r, 'player_name', 'asc').map((x) => x.nfl_id)).toEqual([1, 2, 3])
  })
  it('computes intervals, sides, domain and top/bottom', () => {
    const [lo, hi] = interval(rows[0])
    expect(lo).toBeCloseTo(0.5 - 1.96 * 0.2)
    expect(hi).toBeCloseTo(0.5 + 1.96 * 0.2)
    expect(intervalSide(rows[0])).toBe('above')
    expect(intervalSide(rows[1])).toBe('zero')
    expect(intervalSide(rows[2])).toBe('below')
    const [dlo, dhi] = intervalDomain(rankRows(rows))
    expect(dlo).toBeLessThan(-0.6 - 1.96 * 0.1)
    expect(dhi).toBeGreaterThan(0.5 + 1.96 * 0.2)
    const tb = topBottom(rankRows(rows), 2)
    expect(tb.top.map((x) => x.nfl_id)).toEqual([1, 2])
    expect(tb.bottom.map((x) => x.nfl_id)).toEqual([3, 2])
  })
  it('words reliability', () => {
    expect(reliabilityWord(0.38)).toBe('low')
    expect(reliabilityWord(0.6)).toBe('moderate')
    expect(reliabilityWord(0.8)).toBe('good')
  })
})

describe('markdown', () => {
  const md = '# T\n\n## Other\n- no\n\n## What this does not claim\n- First *one*.\n- Second\n  continued.\n\n## Next\n- not this\n'
  it('extracts bullets of one section', () => {
    expect(sectionBullets(md, 'what this does not claim')).toEqual(['First *one*.', 'Second continued.'])
    expect(sectionBullets(md, 'missing')).toEqual([])
  })
  it('splits inline emphasis', () => {
    expect(inlineSpans('Ghosts are *league-average* and `x` **y**')).toEqual([
      { text: 'Ghosts are ' },
      { text: 'league-average', em: true },
      { text: ' and ' },
      { text: 'x', code: true },
      { text: ' ' },
      { text: 'y', strong: true },
    ])
  })
})

import { forwardTestSummary, latestSubmission, modelMatches } from './evidence'

describe('evidence helpers', () => {
  it('picks the latest scored submission', () => {
    const subs = [
      { model: 'draft (x)', private_rmse: 0.72, date: '2026-12-20' },
      { model: 'main (y)', private_rmse: 0.6, date: '2026-12-21' },
      { model: 'pending', date: '2026-12-22' },
    ]
    expect(latestSubmission(subs).latest?.model).toBe('main (y)')
    expect(latestSubmission(subs).previous?.model).toBe('draft (x)')
    expect(latestSubmission([{ model: 'a', private_rmse: 1 }, { model: 'b', private_rmse: 2 }]).latest?.model).toBe('b')
    expect(latestSubmission(undefined).latest).toBeUndefined()
  })
  it('matches model labels to the report model', () => {
    expect(modelMatches('main (single model, trained on weeks 1-14)', 'main')).toBe(true)
    expect(modelMatches('Main', 'main')).toBe(true)
    expect(modelMatches('draft (single model)', 'main')).toBe(false)
    expect(modelMatches('mainline', 'main')).toBe(false)
    expect(modelMatches(undefined, 'main')).toBe(false)
  })
  it('summarises the forward test', () => {
    expect(forwardTestSummary({ n_players: 0 }).ran).toBe(false)
    expect(forwardTestSummary(undefined).ran).toBe(false)
    const s = forwardTestSummary({ n_players: 80, r: -0.21, p: 0.06 })
    expect(s).toMatchObject({ ran: true, n: 80, r: -0.21, direction: 'expected' })
    expect(s.extras).toEqual([['p', 0.06]])
    expect(forwardTestSummary({ n_players: 80, r: 0.2 }).direction).toBe('opposite')
    expect(forwardTestSummary({ n_players: 80, r: 0.01 }).direction).toBe('flat')
  })
})

import { playsByDefender } from './leaderboard'

describe('playsByDefender', () => {
  it('indexes plays by defender id and skips entries without ids', () => {
    const m = playsByDefender([
      { id: 'a', defender_ids: [1, 2] },
      { id: 'b' },
      { id: 'c', defender_ids: [2, 'x'] },
    ])
    expect(m.get(1)).toEqual(['a'])
    expect(m.get(2)).toEqual(['a', 'c'])
    expect(m.size).toBe(2)
  })
})
