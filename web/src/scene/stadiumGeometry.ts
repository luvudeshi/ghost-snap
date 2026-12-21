import * as THREE from 'three'
import { CENTER_Y } from '../lib/field'

/**
 * The stadium bowl follows a rounded rectangle around the field. Every point
 * is addressed by (segment, fraction) so the same parameter can be evaluated
 * at any outward offset `d`, which keeps quad strips aligned between rows.
 */
export const BOWL = { cx: 60, cy: CENTER_Y, A: 70, B: CENTER_Y + 12, R: 22 }

export interface LoopPoint {
  x: number
  y: number
  nx: number
  ny: number
}

type Seg = { kind: 'line'; ax: number; ay: number; bx: number; by: number; nx: number; ny: number } | { kind: 'arc'; cx: number; cy: number; a0: number; a1: number }

function segments(): Seg[] {
  const { cx, cy, A, B, R } = BOWL
  const sx = A - R
  const sy = B - R
  return [
    { kind: 'line', ax: cx - sx, ay: cy + B, bx: cx + sx, by: cy + B, nx: 0, ny: 1 },
    { kind: 'arc', cx: cx + sx, cy: cy + sy, a0: Math.PI / 2, a1: 0 },
    { kind: 'line', ax: cx + A, ay: cy + sy, bx: cx + A, by: cy - sy, nx: 1, ny: 0 },
    { kind: 'arc', cx: cx + sx, cy: cy - sy, a0: 0, a1: -Math.PI / 2 },
    { kind: 'line', ax: cx + sx, ay: cy - B, bx: cx - sx, by: cy - B, nx: 0, ny: -1 },
    { kind: 'arc', cx: cx - sx, cy: cy - sy, a0: -Math.PI / 2, a1: -Math.PI },
    { kind: 'line', ax: cx - A, ay: cy - sy, bx: cx - A, by: cy + sy, nx: -1, ny: 0 },
    { kind: 'arc', cx: cx - sx, cy: cy + sy, a0: Math.PI, a1: Math.PI / 2 },
  ]
}
const SEGS = segments()

export function segLength(i: number, d: number): number {
  const s = SEGS[i]
  if (s.kind === 'line') return Math.hypot(s.bx - s.ax, s.by - s.ay)
  return Math.abs(s.a1 - s.a0) * (BOWL.R + d)
}

export function evalSeg(i: number, f: number, d: number): LoopPoint {
  const s = SEGS[i]
  if (s.kind === 'line') {
    return { x: s.ax + (s.bx - s.ax) * f + s.nx * d, y: s.ay + (s.by - s.ay) * f + s.ny * d, nx: s.nx, ny: s.ny }
  }
  const a = s.a0 + (s.a1 - s.a0) * f
  const nx = Math.cos(a)
  const ny = Math.sin(a)
  return { x: s.cx + nx * (BOWL.R + d), y: s.cy + ny * (BOWL.R + d), nx, ny }
}

/** Parameter samples around the loop (segment index + fraction), closed. */
export function loopParams(perLine = 24, perArc = 12): Array<[number, number]> {
  const out: Array<[number, number]> = []
  SEGS.forEach((s, i) => {
    const n = s.kind === 'line' ? perLine : perArc
    for (let k = 0; k < n; k++) out.push([i, k / n])
  })
  out.push([0, 0])
  return out
}

/** Points evenly spaced by arc length along the loop at offset d. */
export function loopByArcLength(d: number, spacing: number): LoopPoint[] {
  const out: LoopPoint[] = []
  for (let i = 0; i < SEGS.length; i++) {
    const L = segLength(i, d)
    const n = Math.max(1, Math.floor(L / spacing))
    for (let k = 0; k < n; k++) out.push(evalSeg(i, k / n, d))
  }
  return out
}

/** Cross-section of the bowl from the field outward: [offset d, height h]. */
export type Profile = Array<[number, number]>

/**
 * Sweeps a profile around the loop. Each profile segment gets its own vertices
 * so edges stay crisp. `uv.x` is the loop fraction, `uv.y` the profile fraction.
 */
export function sweepProfile(profile: Profile, params = loopParams()): THREE.BufferGeometry {
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const n = params.length
  for (let p = 0; p < profile.length - 1; p++) {
    const [d0, h0] = profile[p]
    const [d1, h1] = profile[p + 1]
    const base = pos.length / 3
    // uv.x follows arc length so textures are not squashed on the corners.
    const pts = params.map(([si, f]) => [evalSeg(si, f, d0), evalSeg(si, f, d1)] as const)
    const cum = [0]
    for (let j = 1; j < n; j++) cum.push(cum[j - 1] + Math.hypot(pts[j][0].x - pts[j - 1][0].x, pts[j][0].y - pts[j - 1][0].y))
    const total = cum[n - 1] || 1
    for (let j = 0; j < n; j++) {
      const [a, b] = pts[j]
      pos.push(a.x, h0, a.y, b.x, h1, b.y)
      uv.push(cum[j] / total, p / (profile.length - 1), cum[j] / total, (p + 1) / (profile.length - 1))
    }
    for (let j = 0; j < n - 1; j++) {
      const a = base + j * 2
      const b = a + 1
      const c = a + 2
      const d = a + 3
      idx.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Seat rows: [inner offset, outer offset, inner height, outer height]. */
export const SEATING: Array<[number, number, number, number]> = [
  [1.2, 25.5, 2.2, 14.0],
  [28.8, 51.5, 22.8, 45.6],
]

export const BOWL_PROFILE: Profile = [
  [0, 0],
  [0, 1.8], // field wall
  [0.6, 1.8],
  [26, 14.4], // lower bowl rake
  [26, 15.2],
  [26.4, 15.2],
  [26.4, 21.6], // suite level fascia
  [28.2, 21.6],
  [28.2, 22.4],
  [52, 46], // upper bowl rake
  [52, 52], // rim
  [55, 52],
  [55, 0],
]

/** Front face of the suite level (where the LED ribbon board runs). */
export const RIBBON: { d: number; h0: number; h1: number } = { d: 26.35, h0: 16.4, h1: 19.6 }
