import { describe, expect, it } from 'vitest'
import { makeMockPlays } from '../../scripts/make_mock_plays'
import { normalizePlay, validatePlay } from './loadPlay'

describe('validatePlay', () => {
  const { plays, index } = makeMockPlays()
  it('accepts every mock play without errors or warnings', () => {
    expect(plays.length).toBeGreaterThanOrEqual(3)
    for (const p of plays) expect(validatePlay(p)).toEqual({ errors: [], warnings: [] })
  })
  it('indexes plays as <game_id>_<play_id>', () => {
    expect(index[0].id).toBe(`${plays[0].meta.game_id}_${plays[0].meta.play_id}`)
  })
  it('only tracks predicted players after the throw', () => {
    const p = plays[0]
    const after = p.meta.throw_frame + 1
    for (const pl of p.players) {
      const f = p.tracks[String(pl.nfl_id)][after]
      expect(f === null).toBe(!pl.predicted)
    }
  })
  it('rejects malformed plays', () => {
    expect(validatePlay(null).errors.length).toBeGreaterThan(0)
    const bad = structuredClone(plays[0])
    bad.meta.throw_frame = 999
    expect(validatePlay(bad).errors.join()).toMatch(/throw_frame/)
    const short = structuredClone(plays[0])
    short.tracks[String(short.players[0].nfl_id)].pop()
    expect(validatePlay(short).errors.join()).toMatch(/frames/)
  })
  it('normalizes ghosts that start one frame after the throw', () => {
    const p = structuredClone(plays[0])
    const id = Object.keys(p.ghosts!)[0]
    p.ghosts![id] = p.ghosts![id].slice(1)
    p.ghost_sigma![id] = p.ghost_sigma![id].slice(1)
    for (const s of p.samples!) s[id] = s[id].slice(1)
    expect(validatePlay(p).warnings).toEqual([])
    const n = normalizePlay(p)
    const full = p.num_frames - p.meta.throw_frame
    expect(n.ghosts![id].length).toBe(full)
    expect(n.samples![0][id].length).toBe(full)
    expect(n.ghost_sigma![id][0]).toBe(0)
    const f = p.tracks[id][p.meta.throw_frame]!
    expect(n.ghosts![id][0]).toEqual([f[0], f[1]])
  })
})

describe('useWhatIf.applyEdit', () => {
  it('ignores non-finite edits', async () => {
    const { useWhatIf } = await import('../state/store')
    useWhatIf.getState().reset()
    useWhatIf.getState().applyEdit({ nfl_id: 1, x: NaN, y: 2, o: 0, x0: 1, y0: 2, o0: 0 })
    expect(useWhatIf.getState().edits).toEqual({})
    useWhatIf.getState().applyEdit({ nfl_id: 1, x: 3, y: 2, o: 0, x0: 1, y0: 2, o0: 0 })
    expect(useWhatIf.getState().edits[1].x).toBe(3)
  })
})
