import { describe, expect, it } from 'vitest'
import type { Track, XY } from '../data/types'
import { catmullRom, lerpAngleDeg, pathKinematics, samplePath, sampleTrack } from './interp'

describe('lerpAngleDeg', () => {
  it('takes the shortest arc across 0/360', () => {
    expect(lerpAngleDeg(350, 10, 0.5)).toBeCloseTo(0)
    expect(lerpAngleDeg(10, 350, 0.25)).toBeCloseTo(5)
    expect(lerpAngleDeg(90, 270, 0)).toBeCloseTo(90)
  })
})

describe('catmullRom', () => {
  it('passes through the control points and is linear on a line', () => {
    expect(catmullRom(0, 1, 2, 3, 0)).toBe(1)
    expect(catmullRom(0, 1, 2, 3, 1)).toBe(2)
    expect(catmullRom(0, 1, 2, 3, 0.5)).toBeCloseTo(1.5)
  })
})

describe('sampleTrack', () => {
  const track: Track = [
    [10, 20, 5, 90, 90],
    [10.5, 20, 5, 90, 90],
    [11, 20, 5, 90, 90],
    null,
    null,
  ]
  it('interpolates between tracked frames', () => {
    const s = sampleTrack(track, 0.5)!
    expect(s.x).toBeCloseTo(10.25)
    expect(s.tracked).toBe(true)
  })
  it('dead-reckons with decaying speed after the last tracked frame', () => {
    const s = sampleTrack(track, 4)!
    expect(s.tracked).toBe(false)
    expect(s.untrackedFor).toBeCloseTo(0.2)
    expect(s.x).toBeGreaterThan(11)
    expect(s.x).toBeLessThan(11 + 5 * 0.2) // slower than constant velocity
    expect(s.s).toBeLessThan(5)
  })
  it('clamps out-of-range times', () => {
    expect(sampleTrack(track, -3)!.x).toBe(10)
  })
})

describe('paths', () => {
  const path: XY[] = Array.from({ length: 11 }, (_, i) => [i, 0])
  it('samples and differentiates a straight 10 Hz path', () => {
    expect(samplePath(path, 2.5)[0]).toBeCloseTo(2.5)
    const k = pathKinematics(path, 5)
    expect(k.s).toBeCloseTo(10) // 1 yd per frame at 10 Hz
    expect(k.dir).toBeCloseTo(90) // +x
  })
})
