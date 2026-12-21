import { describe, expect, it } from 'vitest'
import { downDistance, ordinal, prettyEnum, quarterLabel, resultLabel, yardLine } from './format'

describe('format', () => {
  it('formats ordinals', () => {
    expect([1, 2, 3, 4, 11, 22].map(ordinal)).toEqual(['1ST', '2ND', '3RD', '4TH', '11TH', '22ND'])
  })
  it('formats down and distance, including goal to go', () => {
    expect(downDistance({ down: 3, yards_to_go: 7, los_x: 40 })).toBe('3RD & 7')
    expect(downDistance({ down: 1, yards_to_go: 6, los_x: 104 })).toBe('1ST & GOAL')
  })
  it('maps BDB pass results', () => {
    expect(resultLabel('IN').label).toBe('Intercepted')
    expect(resultLabel('C').code).toBe('C')
    expect(resultLabel('Complete').code).toBe('C')
  })
  it('prettifies enums and yard lines', () => {
    expect(prettyEnum('COVER_3_ZONE')).toBe('Cover 3 Zone')
    expect(quarterLabel(5)).toBe('OT')
    expect(yardLine(38)).toBe('OWN 28')
    expect(yardLine(85)).toBe('OPP 25')
  })
})
