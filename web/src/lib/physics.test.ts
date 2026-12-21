import { describe, expect, it } from 'vitest'
import { apexHeight, ballPosition, makeBallArc } from './ballArc'
import { cameraPose } from './cameraMath'
import { headingToYaw, headingVec, vecHeading } from './field'
import { gridAt, gridMax, makeGrid, silvermanBandwidth, splatKDE } from './kde'
import { cadence, gaitWeights } from './locomotion'

describe('ball arc', () => {
  const arc = makeBallArc({ x: 30, y: 26 }, { x: 60, y: 20 }, 2)
  it('starts and ends at the requested heights and points', () => {
    const a = ballPosition(arc, 0)
    const b = ballPosition(arc, 2)
    expect(a.h).toBeCloseTo(2)
    expect(b.h).toBeCloseTo(1.3)
    expect(b.x).toBeCloseTo(60)
    expect(b.y).toBeCloseTo(20)
  })
  it('has a realistic apex for a 2 s throw', () => {
    expect(apexHeight(arc)).toBeGreaterThan(5)
    expect(apexHeight(arc)).toBeLessThan(9)
  })
})

describe('headings', () => {
  it('uses the NGS convention (0° = +y, clockwise)', () => {
    const [x, y] = headingVec(90)
    expect(x).toBeCloseTo(1)
    expect(y).toBeCloseTo(0)
    expect(vecHeading(0, 1)).toBeCloseTo(0)
    expect(vecHeading(-1, 0)).toBeCloseTo(270)
  })
  it('maps heading to a yaw that turns +Z onto the heading vector', () => {
    const yaw = headingToYaw(90)
    // Rotating (0,0,1) by yaw about Y gives (sin yaw, 0, cos yaw) = (x, -, y) in data space.
    expect(Math.sin(yaw)).toBeCloseTo(1)
    expect(Math.cos(yaw)).toBeCloseTo(0)
  })
})

describe('KDE', () => {
  it('peaks at the sample cloud and decays away from it', () => {
    const g = makeGrid(0, 0, 20, 20, 0.5)
    const pts: [number, number][] = [
      [10, 10],
      [10.4, 9.8],
      [9.7, 10.2],
    ]
    splatKDE(g, pts, silvermanBandwidth(pts))
    expect(gridAt(g, 10, 10)).toBeGreaterThan(gridAt(g, 14, 10))
    expect(gridMax(g)).toBeGreaterThan(1)
  })
  it('bandwidth grows with spread', () => {
    const tight: [number, number][] = Array.from({ length: 30 }, (_, i) => [i * 0.01, 0])
    const wide: [number, number][] = Array.from({ length: 30 }, (_, i) => [i * 0.3, 0])
    expect(silvermanBandwidth(wide)).toBeGreaterThan(silvermanBandwidth(tight))
  })
})

describe('locomotion', () => {
  it('weights always sum to 1 and pick the right gait', () => {
    for (const s of [0, 0.8, 2, 4.2, 6, 9, 12]) {
      const w = gaitWeights(s)
      expect(w.idle + w.walk + w.jog + w.sprint).toBeCloseTo(1)
    }
    expect(gaitWeights(0).idle).toBe(1)
    expect(gaitWeights(4.2).jog).toBeCloseTo(1)
    expect(gaitWeights(10).sprint).toBe(1)
  })
  it('cadence increases with speed', () => {
    const d = { walk: 1, jog: 0.7, sprint: 0.6 }
    expect(cadence(0, d)).toBe(0)
    expect(cadence(7, d)).toBeGreaterThan(cadence(2, d))
  })
})

describe('cameras', () => {
  const ctx = { ball: { x: 50, y: 26, h: 2 }, centroid: { x: 52, y: 26 }, aspect: 16 / 9 }
  it('places the broadcast camera on the high sideline looking at the field', () => {
    const p = cameraPose('broadcast', ctx)
    expect(p.pos[2]).toBeGreaterThan(53.3)
    expect(p.pos[1]).toBeGreaterThan(10)
  })
  it('puts the POV camera at eye height', () => {
    const p = cameraPose('pov', { ...ctx, pov: { x: 60, y: 30, o: 270 } })
    expect(p.pos[1]).toBeCloseTo(1.9)
  })
  it('widens the FOV on narrow screens', () => {
    expect(cameraPose('all22', { ...ctx, aspect: 0.6 }).fov).toBeGreaterThan(cameraPose('all22', ctx).fov)
  })
})
